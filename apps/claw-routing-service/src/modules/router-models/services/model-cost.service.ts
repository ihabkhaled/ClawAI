import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  calculateCostMicroUsd,
  calculateWeightedTokens,
  classifyMediaOutputModel,
  estimateWeightedTokens,
  hasUsablePricing,
} from '@claw/shared-utilities';
import { EventPattern, type ModelCostRates, type RawTokenBreakdown } from '@claw/shared-types';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { AppConfig } from '../../../app/config/app.config';
import {
  CostClass,
  CostConfidence,
  LocalComputeOwnership,
  ModelCostSource,
  type ModelCostVersion,
} from '../../../generated/prisma';
import {
  AGGREGATOR_COST_PROVIDERS,
  CUSTOM_COST_PROVIDER_PREFIX,
  LOCAL_COST_PROVIDERS,
  PRISMA_TO_SHARED_COST_CLASS,
} from '../constants/model-cost.constants';
import { MODEL_ID_PATH_PREFIXES } from '../constants/model-discovery.constants';
import { readAccessClassEdges } from '../utilities/access-class-edges.utility';
import { normalizeModelId } from '../utilities/model-alias-matching.utility';
import { dearestMediaSibling } from '../utilities/media-fallback-rate.utility';
import { stripDatedSnapshot } from '../utilities/model-family.utility';
import { type ProviderPriceLists } from '../types/model-cost-price-lists.types';
import { readOnce } from '../utilities/read-once.utility';
import { shownPriceBand } from '../utilities/shown-price-band.utility';
import { ModelCostRepository } from '../repositories/model-cost.repository';
import { buildSyncedPriceInput, isRejection } from '../utilities/synced-model-price.utility';
import {
  ratesAreUnchanged,
  toModelCostSnapshot,
  toOptionalBigInt,
} from '../utilities/model-cost-record.utility';
import { MODEL_COST_CATALOG_BATCH_SIZE } from '../constants/model-cost-catalog.constants';
import {
  type ModelCostQuote,
  type ModelTokenPrice,
  type ResolvedCostClass,
} from '../types/model-cost-quote.types';
import {
  type ApplySyncedCostResult,
  type ModelCostPublishRequest,
  type ModelCostRateDto,
  type ModelCostSnapshot,
  type PublishedModelPrices,
  type PublishModelCostInput,
} from '../types/model-cost.types';

// Owns what a model costs. Quota is metered in cost-normalized weighted tokens,
// so this is the number every allowance ultimately derives from.
//
// Two rules here are load-bearing and easy to get wrong:
//   1. An automated sync NEVER overwrites an active administrator override.
//      Losing a hand-negotiated rate to a nightly scrape would silently mis-bill
//      every request on that model.
//   2. An unpriced model is UNSAFE, not free. Returning `isPriced: false` lets
//      the caller fail closed on a limited plan instead of granting unbounded
//      provider spend.
@Injectable()
export class ModelCostService {
  private readonly logger = new Logger(ModelCostService.name);

  constructor(
    private readonly repository: ModelCostRepository,
    // @Optional() matches the house style for every other publisher in this
    // service. A price is authoritative in Postgres the moment `publish`
    // commits; the event is only a cache hint, so a broker that is down must
    // degrade to a 300 s staleness window, never fail the administrator's
    // repricing.
    @Optional() private readonly rabbitMQ?: RabbitMQService,
    // The price lines of a first class (ADR-344). Without it, the registry defaults apply.
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async getSnapshot(
    provider: string,
    modelKey: string,
    priceLists: ProviderPriceLists = {},
  ): Promise<ModelCostSnapshot> {
    this.logger.debug(`getSnapshot: provider=${provider} model=${modelKey}`);
    const record = await this.repository.findActive(provider, modelKey);
    if (record) {
      return toModelCostSnapshot(record);
    }
    const aliased = await this.findAliasRecord(provider, modelKey);
    return aliased
      ? toModelCostSnapshot(aliased)
      : this.unpricedSnapshot(provider, modelKey, priceLists);
  }

  // The model's OWN price written under another spelling of its id. Never
  // another model's row, so a publish may carry rates over from it.
  private async findAliasRecord(
    provider: string,
    modelKey: string,
  ): Promise<ModelCostVersion | null> {
    // Providers decorate their own ids. Gemini answers `models/gemini-2.5-flash`
    // where the price row is written `gemini-2.5-flash`, so an exact-match
    // lookup called a PRICED model unpriced and the reservation refused it.
    // `normalizeModelId` strips only decoration — never a dated suffix or a size
    // marker, which name a different model.
    const normalized = normalizeModelId(modelKey, provider);
    if (normalized !== modelKey.toLowerCase()) {
      const byNormalized = await this.repository.findActive(provider, normalized);
      if (byNormalized) {
        this.logger.debug(`findAliasRecord: matched ${modelKey} as ${normalized}`);
        return byNormalized;
      }
    }
    // A dated snapshot is the SAME model as its family, released on a date.
    // `claude-haiku-4-5-20251001` is `claude-haiku-4-5`; refusing it as unpriced
    // is a lookup miss, not a pricing gap. Deliberately narrow: only a trailing
    // date is stripped, never a version or size marker, which name a different
    // model with a different price.
    const family = stripDatedSnapshot(normalized);
    if (family !== normalized) {
      const byFamily = await this.repository.findActive(provider, family);
      if (byFamily) {
        this.logger.debug(`findAliasRecord: matched dated ${modelKey} as family ${family}`);
        return byFamily;
      }
    }
    return this.findDecoratedRecord(provider, normalized);
  }

  // The other direction: the row was written WITH the provider's decoration
  // (`models/gemini-4-argon`, as the Gemini catalog spells it) and the caller asks
  // without it, as auth-service does for every reservation. Last, so a row under
  // the bare id always wins.
  private async findDecoratedRecord(
    provider: string,
    normalized: string,
  ): Promise<ModelCostVersion | null> {
    for (const prefix of MODEL_ID_PATH_PREFIXES) {
      const decorated = await this.repository.findActive(provider, `${prefix}${normalized}`);
      if (decorated) {
        this.logger.debug(`findDecoratedRecord: matched ${normalized} as ${prefix}${normalized}`);
        return decorated;
      }
    }
    return null;
  }

  async getKnownCostClass(provider: string, modelKey: string): Promise<string | undefined> {
    const snapshot = await this.getSnapshot(provider, modelKey);
    return snapshot.isPriced ? snapshot.costClass : undefined;
  }

  // The class every model would be gated by, resolved through getSnapshot so a
  // decorated id, a dated snapshot and the provider fallback behave exactly as
  // they do when a message is sent. Batched: each lookup is up to three queries.
  async resolveCostClasses(
    models: ReadonlyArray<{ provider: string; model: string }>,
    freeModelPriceCap?: number | null,
  ): Promise<ResolvedCostClass[]> {
    const resolved: ResolvedCostClass[] = [];
    // A provider's price list is read once per lookup: hundreds of unpriced models each
    // loading it again took longer than the callers wait.
    const priceLists: ProviderPriceLists = {};
    const edges = readAccessClassEdges(this.settings);
    for (let start = 0; start < models.length; start += MODEL_COST_CATALOG_BATCH_SIZE) {
      const batch = models.slice(start, start + MODEL_COST_CATALOG_BATCH_SIZE);
      resolved.push(
        ...(await Promise.all(
          batch.map(async ({ provider, model }) => {
            const snapshot = await this.getSnapshot(provider, model, priceLists);
            return {
              provider,
              model,
              costClass: snapshot.isPriced ? snapshot.costClass : null,
              priceBand: shownPriceBand(snapshot, edges),
              // The same price auth-service charges, fallback included, so the picker and the
              // reservation agree on what is dear.
              ...(typeof freeModelPriceCap === 'number'
                ? {
                    aboveFreeCap:
                      snapshot.outputPerMillionMicroUsd !== null &&
                      snapshot.outputPerMillionMicroUsd > freeModelPriceCap,
                  }
                : {}),
            };
          }),
        )),
      );
    }
    return resolved;
  }

  /**
   * Every active model that has a token price, for auth-service's plan affordability rule (ADR-350).
   * Models priced per unit (picture, video, audio) are left out.
   */
  async listTokenPrices(): Promise<ModelTokenPrice[]> {
    const rows = await this.repository.listActive();
    return rows.flatMap((row) => {
      const inputPerMillionMicroUsd = Number(row.inputPerMillionMicroUsd ?? 0);
      const outputPerMillionMicroUsd = Number(row.outputPerMillionMicroUsd ?? 0);
      return inputPerMillionMicroUsd + outputPerMillionMicroUsd > 0
        ? [
            {
              provider: row.provider,
              model: row.modelKey,
              costClass: row.costClass,
              inputPerMillionMicroUsd,
              outputPerMillionMicroUsd,
            },
          ]
        : [];
    });
  }

  /**
   * A deliberately pessimistic stand-in for a model nobody has priced.
   *
   * The catalogue is discovered from the providers and moves faster than the
   * price list a human maintains: at the time this was written 161 of 170
   * exposed chat models had no rate, and `unpriced => blocked` made almost the
   * whole product unusable. Providers do not publish rates through their model
   * APIs, so there is nothing to sync — pricing is a human input.
   *
   * Blocking is safe and unusable. Charging nothing is usable and unbounded.
   * This is the third option: charge the dearest rate the provider actually
   * publishes, so spend stays bounded and can never be UNDER-counted, and say
   * loudly that it happened. An operator turns it off with
   * `payg.credit.fallbackPricing.enabled = false` and gets blocking back.
   */
  private async providerFallbackSnapshot(
    provider: string,
    modelKey: string,
    priceLists: ProviderPriceLists,
  ): Promise<ModelCostSnapshot | null> {
    // An aggregator hosts many third-party models at wildly different prices:
    // "the dearest one we know" is meaningless there, so refuse (UNPRICED)
    // instead of guessing.
    if (ModelCostService.isAggregatorProvider(provider)) {
      return null;
    }
    // A media-generation id (image, video, speech, music) is charged at the dearest priced
    // row of its OWN family, never at a chat token rate; no sibling means UNPRICED.
    const media = classifyMediaOutputModel(modelKey, provider);
    const dearest =
      media === undefined
        ? await readOnce((priceLists.dearest ??= new Map()), provider, () =>
            this.repository.findMostExpensiveForProvider(provider),
          )
        : dearestMediaSibling(
            await readOnce((priceLists.active ??= new Map()), provider, () =>
              this.repository.findActiveForProvider(provider),
            ),
            provider,
            media,
          );
    if (dearest === null) {
      return null;
    }
    this.logger.warn(
      `providerFallbackSnapshot: ${provider}/${modelKey} has no published price — charging at ${dearest.modelKey}'s rate. Publish a real price for it.`,
    );
    return {
      ...toModelCostSnapshot(dearest),
      provider,
      model: modelKey,
      isPriced: true,
      isFallbackRate: true,
    };
  }

  // No registry row. Local models fall back to the configured compute cost;
  // everything else is explicitly unpriced.
  private async unpricedSnapshot(
    provider: string,
    modelKey: string,
    priceLists: ProviderPriceLists,
  ): Promise<ModelCostSnapshot> {
    const config = AppConfig.get();
    const isLocal = ModelCostService.isLocalProvider(provider);
    if (!isLocal) {
      this.logger.warn(`unpricedSnapshot: no active cost row for ${provider}/${modelKey}`);
      // A PAID provider we cannot price: charge the provider's dearest known
      // rate rather than refusing, unless an operator has turned that off.
      // A LOCAL provider never reaches here — its zero-rate branch is below and
      // must never be reached by a metered provider (rule 37 rule 6).
      if (config.PAYG_FALLBACK_PRICING_ENABLED) {
        const fallback = await this.providerFallbackSnapshot(provider, modelKey, priceLists);
        if (fallback !== null) {
          return fallback;
        }
      }
      return ModelCostService.emptySnapshot(provider, modelKey, null);
    }

    const ownership =
      config.LOCAL_COMPUTE_OWNERSHIP === 'PLATFORM_HOSTED'
        ? LocalComputeOwnership.PLATFORM_HOSTED
        : LocalComputeOwnership.USER_OWNED;

    if (ownership === LocalComputeOwnership.USER_OWNED) {
      // The user's own hardware: genuinely zero marginal cost to the platform.
      return {
        ...ModelCostService.emptySnapshot(provider, modelKey, ownership),
        inputPerMillionMicroUsd: 0,
        outputPerMillionMicroUsd: 0,
        costClass: PRISMA_TO_SHARED_COST_CLASS[CostClass.FREE],
        isPriced: true,
        isFallbackRate: false,
      };
    }

    const rate = config.LOCAL_COMPUTE_COST_PER_MILLION_MICRO_USD;
    if (rate <= 0) {
      // Hosting the compute but pricing it at zero is a misconfiguration, not a
      // free tier. Fail closed rather than serve unlimited free inference.
      this.logger.error(
        'unpricedSnapshot: LOCAL_COMPUTE_OWNERSHIP=PLATFORM_HOSTED with a zero cost estimate — treating local models as UNPRICED',
      );
      return ModelCostService.emptySnapshot(provider, modelKey, ownership);
    }
    return {
      ...ModelCostService.emptySnapshot(provider, modelKey, ownership),
      inputPerMillionMicroUsd: rate,
      outputPerMillionMicroUsd: rate,
      costClass: PRISMA_TO_SHARED_COST_CLASS[CostClass.CHEAP],
      isPriced: true,
      isFallbackRate: false,
    };
  }

  static isAggregatorProvider(provider: string): boolean {
    const normalized = provider.toUpperCase();
    return (
      AGGREGATOR_COST_PROVIDERS.includes(normalized) ||
      normalized.startsWith(CUSTOM_COST_PROVIDER_PREFIX)
    );
  }

  private static isLocalProvider(provider: string): boolean {
    const normalized = provider.toUpperCase();
    return LOCAL_COST_PROVIDERS.includes(normalized);
  }

  private static emptySnapshot(
    provider: string,
    modelKey: string,
    ownership: LocalComputeOwnership | null,
  ): ModelCostSnapshot {
    return {
      provider,
      model: modelKey,
      version: 0,
      currency: 'USD',
      inputPerMillionMicroUsd: null,
      outputPerMillionMicroUsd: null,
      cachedInputPerMillionMicroUsd: null,
      audioInputPerMillionMicroUsd: null,
      cachedAudioInputPerMillionMicroUsd: null,
      cacheWritePerMillionMicroUsd: null,
      reasoningPerMillionMicroUsd: null,
      imagePerUnitMicroUsd: null,
      audioPerUnitMicroUsd: null,
      videoPerUnitMicroUsd: null,
      toolCallPerUnitMicroUsd: null,
      searchCallPerUnitMicroUsd: null,
      codeRunPerUnitMicroUsd: null,
      ttsPerCharacterMicroUsd: null,
      longContextThresholdTokens: null,
      longContextInputPerMillionMicroUsd: null,
      longContextCachedInputPerMillionMicroUsd: null,
      longContextOutputPerMillionMicroUsd: null,
      costClass: PRISMA_TO_SHARED_COST_CLASS[CostClass.STANDARD],
      isAdminOverride: false,
      effectiveFrom: new Date(0).toISOString(),
      lastVerifiedAt: null,
      source: ModelCostSource.SEED,
      isPriced: false,
      isFallbackRate: false,
      localComputeOwnership: ownership,
    };
  }

  // Administrator publish. Always mints a new version — history is never
  // rewritten, so a past usage record can still be re-priced with the rates that
  // were in force when it ran.
  async publish(input: ModelCostPublishRequest): Promise<number> {
    // The first row under an exact id takes over from the alias row the model was
    // billed from, so its rates carry over too. An exact row, if there is one,
    // wins over this inside the repository's transaction.
    const aliased = await this.findAliasRecord(input.provider, input.modelKey);
    const record = await this.repository.publish(
      input,
      aliased,
      readAccessClassEdges(this.settings),
    );
    this.logger.log(
      `publish: ${input.provider}/${input.modelKey} v${record.version} source=${input.source} override=${input.isAdminOverride}`,
    );
    // auth-service caches a provider rate for PAYG_RATE_CACHE_TTL_SECONDS
    // (300 s) while reserving PAYG credit. Without this the new price would not
    // reach the wallet for up to five minutes, so an administrator correcting a
    // wrong rate would keep mis-billing users for the rest of the TTL. This
    // makes the correction land on the NEXT request instead.
    //
    // Fire-and-forget on purpose: the price is already committed and
    // authoritative in Postgres. Blocking the administrator's request on the
    // broker, or failing their publish because the broker is down, would trade
    // a bounded 300 s staleness for an outright outage.
    void this.safePublish(EventPattern.ROUTING_MODEL_COST_PUBLISHED, {
      provider: input.provider,
      modelKey: input.modelKey,
      version: record.version,
    });
    return record.version;
  }

  // Payload is deliberately just the identity and the version — never the
  // rates. A rate is a margin input, and an event on a topic exchange is
  // readable by any consumer that binds to the pattern; the consumer that needs
  // the number re-reads it over the authenticated internal route.
  private async safePublish(pattern: EventPattern, payload: unknown): Promise<void> {
    if (this.rabbitMQ === undefined) {
      return;
    }
    try {
      await this.rabbitMQ.publish(pattern, payload);
    } catch (error) {
      this.logger.warn(`event publish failed pattern=${pattern}: ${(error as Error).message}`);
    }
  }

  // Applies rates discovered by an automated sync. Refuses to touch a model an
  // administrator has pinned, and skips a no-op rather than churning versions.
  async applySyncedRates(input: PublishModelCostInput): Promise<ApplySyncedCostResult> {
    const active = await this.repository.findActive(input.provider, input.modelKey);
    if (active?.isAdminOverride) {
      this.logger.warn(
        `applySyncedRates: skipped ${input.provider}/${input.modelKey} — administrator override active`,
      );
      return { applied: false, reason: 'ADMIN_OVERRIDE_ACTIVE' };
    }
    if (active && ratesAreUnchanged(active, input)) {
      await this.repository.touchVerified(active.id);
      return { applied: false, reason: 'RATES_UNCHANGED' };
    }
    // Routed through `publish` on purpose, so ROUTING_MODEL_COST_PUBLISHED is
    // emitted exactly when a rate ACTUALLY changed. Both early returns above
    // leave the stored price untouched, so neither may bust a downstream cache:
    // a nightly no-op sync must not wake every consumer's rate cache.
    const version = await this.publish({ ...input, isAdminOverride: false });
    return { applied: true, version };
  }

  // Applies prices the provider itself published (connector models snapshot).
  // Precedence ADMIN_OVERRIDE > PROVIDER_SYNC > SEED; see buildSyncedPriceInput
  // for what is refused. Idempotent, and the cost-published event fires only
  // when a rate actually changed (applySyncedRates owns that).
  // `maxChangeFactor` is the routing.syncedPriceMaxChangeFactor setting, read once
  // per sync run by the caller (ADR-299); a first price is never checked against it.
  async applyPublishedPrices(
    prices: PublishedModelPrices,
    maxChangeFactor: number,
  ): Promise<ApplySyncedCostResult> {
    const active = await this.repository.findActive(prices.provider, prices.modelKey);
    const billedFrom = active ?? (await this.findAliasRecord(prices.provider, prices.modelKey));
    const built = buildSyncedPriceInput(
      prices,
      active,
      maxChangeFactor,
      billedFrom,
      readAccessClassEdges(this.settings),
    );
    return isRejection(built) ? built : this.applySyncedRates(built);
  }

  // Adapts a validated DTO (numbers) to the repository shape (BigInt).
  async publishFromDto(
    dto: ModelCostRateDto,
    source: ModelCostSource,
    isAdminOverride: boolean,
  ): Promise<number> {
    return this.publish({
      provider: dto.provider,
      modelKey: dto.modelKey,
      currency: dto.currency,
      inputPerMillionMicroUsd: toOptionalBigInt(dto.inputPerMillionMicroUsd),
      outputPerMillionMicroUsd: toOptionalBigInt(dto.outputPerMillionMicroUsd),
      cachedInputPerMillionMicroUsd: toOptionalBigInt(dto.cachedInputPerMillionMicroUsd),
      audioInputPerMillionMicroUsd: toOptionalBigInt(dto.audioInputPerMillionMicroUsd),
      cachedAudioInputPerMillionMicroUsd: toOptionalBigInt(dto.cachedAudioInputPerMillionMicroUsd),
      cacheWritePerMillionMicroUsd: toOptionalBigInt(dto.cacheWritePerMillionMicroUsd),
      reasoningPerMillionMicroUsd: toOptionalBigInt(dto.reasoningPerMillionMicroUsd),
      imagePerUnitMicroUsd: toOptionalBigInt(dto.imagePerUnitMicroUsd),
      audioPerUnitMicroUsd: toOptionalBigInt(dto.audioPerUnitMicroUsd),
      videoPerUnitMicroUsd: toOptionalBigInt(dto.videoPerUnitMicroUsd),
      toolCallPerUnitMicroUsd: toOptionalBigInt(dto.toolCallPerUnitMicroUsd),
      searchCallPerUnitMicroUsd: toOptionalBigInt(dto.searchCallPerUnitMicroUsd),
      codeRunPerUnitMicroUsd: toOptionalBigInt(dto.codeRunPerUnitMicroUsd),
      ttsPerCharacterMicroUsd: toOptionalBigInt(dto.ttsPerCharacterMicroUsd),
      longContextThresholdTokens: toOptionalBigInt(dto.longContextThresholdTokens),
      longContextInputPerMillionMicroUsd: toOptionalBigInt(dto.longContextInputPerMillionMicroUsd),
      longContextCachedInputPerMillionMicroUsd: toOptionalBigInt(
        dto.longContextCachedInputPerMillionMicroUsd,
      ),
      longContextOutputPerMillionMicroUsd: toOptionalBigInt(
        dto.longContextOutputPerMillionMicroUsd,
      ),
      costClass: dto.costClass,
      confidence: ModelCostService.defaultConfidence(source),
      source,
      isAdminOverride,
      localComputeOwnership: dto.localComputeOwnership,
      createdByUserId: null,
      notes: dto.notes,
    });
  }

  // Worst-case pre-flight cost. `maxOutputTokens` is the ceiling the request
  // could produce, not a likely value — a reservation that only covers the
  // typical case does not actually bound spend.
  async estimate(params: {
    provider: string;
    modelKey: string;
    promptTokens: number;
    maxOutputTokens: number;
  }): Promise<ModelCostQuote> {
    const snapshot = await this.getSnapshot(params.provider, params.modelKey);
    if (!snapshot.isPriced || !hasUsablePricing(snapshot)) {
      return { weightedTokens: 0, costMicroUsd: 0, isPriced: false };
    }
    const weightedTokens = estimateWeightedTokens(
      params.promptTokens,
      params.maxOutputTokens,
      snapshot,
    );
    return { weightedTokens, costMicroUsd: weightedTokens, isPriced: true };
  }

  // Post-execution price from measured usage.
  async price(params: {
    provider: string;
    modelKey: string;
    raw: RawTokenBreakdown;
  }): Promise<{ weightedTokens: number; costMicroUsd: number; isPriced: boolean }> {
    const snapshot = await this.getSnapshot(params.provider, params.modelKey);
    if (!snapshot.isPriced || !hasUsablePricing(snapshot)) {
      return { weightedTokens: 0, costMicroUsd: 0, isPriced: false };
    }
    const rates: ModelCostRates = snapshot;
    return {
      weightedTokens: calculateWeightedTokens(params.raw, rates),
      costMicroUsd: calculateCostMicroUsd(params.raw, rates),
      isPriced: true,
    };
  }

  async listActive(): Promise<ModelCostSnapshot[]> {
    const records = await this.repository.listActive();
    return records.map((record) => toModelCostSnapshot(record));
  }

  async listVersions(provider: string, modelKey: string): Promise<ModelCostSnapshot[]> {
    const records = await this.repository.listVersions(provider, modelKey);
    return records.map((record) => toModelCostSnapshot(record));
  }

  // Confidence label used when seeding a model whose price came from a public
  // card rather than a contract.
  static defaultConfidence(source: ModelCostSource): CostConfidence {
    return source === ModelCostSource.ADMIN_OVERRIDE
      ? CostConfidence.EXACT
      : CostConfidence.ESTIMATED;
  }
}
