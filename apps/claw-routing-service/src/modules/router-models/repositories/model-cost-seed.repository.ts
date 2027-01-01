import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import {
  type CostClass,
  CostConfidence,
  ModelCostSource,
  type ModelCostVersion,
  type ModelCostVersionCreateInput,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { acquireTransactionLock } from '../../../common/utilities/advisory-lock.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { SeedApplyOutcome } from '../../../common/enums';
import {
  MODEL_COST_SEED_LOCK_ID,
  MODEL_COST_SEED_NOTES,
} from '../constants/model-cost-seed.constants';
import { COST_CLASSES_CHEAPEST_FIRST } from '../constants/model-cost.constants';
import { SEED_STATUS_COMPLETED, SEED_STATUS_RUNNING } from '../constants/router-models.constants';
import { matchesKeys } from '../utilities/model-import.utility';
import { ratesAreUnchanged, toBigInt } from '../utilities/model-cost-record.utility';
import type {
  ModelCostSeedCacheWriteFill,
  ModelCostSeedEntry,
  ModelCostSeedInput,
  ModelCostSeedRepricedModel,
  ModelCostSeedResult,
} from '../types/model-cost-seed.types';
import type { ModelCostLongContextInput, ModelCostRateInput } from '../types/model-cost.types';
import type { ModelCostSeedToolRateFill } from '../types/model-cost-seed-tool-rates.types';

@Injectable()
export class ModelCostSeedRepository {
  private readonly logger = new Logger(ModelCostSeedRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Applies the list-price bootstrap exactly once per (name, version).
   *
   * Same three-layer run-once mechanism as `DeploymentSeedRepository`: a
   * transaction-scoped advisory lock so booting replicas serialise instead of
   * racing, a `SeedExecution` ledger row keyed on (name, version), and a
   * checksum so a COMPLETED row whose payload has since changed is REPORTED
   * rather than re-applied.
   *
   * The write itself only ever FILLS A GAP. A model that already has any price
   * history — an administrator override, a synced rate, even a retired version
   * — is skipped entirely. Two consequences, both intended:
   *   1. An administrator override can never be clobbered by this seed. That is
   *      the same invariant `applySyncedRates` enforces against a nightly
   *      scrape, and losing a hand-negotiated rate silently mis-bills every
   *      request on that model until someone notices.
   *   2. Skipping on ANY history, not just an ACTIVE row, keeps the version
   *      counter honest. Inserting version 1 for a model whose v1 was retired
   *      would collide with `@@unique([provider, modelKey, version])`.
   */
  async applyOnce(input: ModelCostSeedInput): Promise<ModelCostSeedResult> {
    this.logger.debug(
      `applyOnce: name=${input.name} version=${String(input.version)} entries=${String(input.entries.length)}`,
    );

    return this.prisma.transaction(async (transaction) => {
      await acquireTransactionLock(transaction, MODEL_COST_SEED_LOCK_ID);

      const execution = await transaction.orm.public.SeedExecution.where({
        name: input.name,
        version: input.version,
      }).first();

      if (execution?.status === SEED_STATUS_COMPLETED) {
        const outcome =
          execution.checksum === input.checksum
            ? SeedApplyOutcome.ALREADY_APPLIED
            : SeedApplyOutcome.CHECKSUM_MISMATCH;
        this.logger.debug(`applyOnce: short-circuit outcome=${outcome}`);
        return { outcome, inserted: 0, skipped: input.entries.length, repriced: [] };
      }

      await transaction.orm.public.SeedExecution.upsert({
        create: {
          name: input.name,
          version: input.version,
          checksum: input.checksum,
          status: SEED_STATUS_RUNNING,
        },
        update: { checksum: input.checksum, status: SEED_STATUS_RUNNING, error: null },
        conflictOn: ['name', 'version'],
      });

      const priced = await transaction.orm.public.ModelCostVersion.where((version) =>
        matchesKeys(version, input.entries),
      )
        .select('provider', 'modelKey')
        .all();
      const alreadyPriced = new Set(
        priced.map(({ provider, modelKey }) => `${provider}:${modelKey}`),
      );
      const missing = input.entries.filter(
        (entry) => !alreadyPriced.has(`${entry.provider}:${entry.modelKey}`),
      );

      if (missing.length > 0) {
        await transaction.orm.public.ModelCostVersion.createAndCount(
          missing.map((entry) => ModelCostSeedRepository.seededRow(entry, 1)),
        );
      }

      const superseded = await ModelCostSeedRepository.supersedeSeededPrices(
        transaction,
        input.entries.filter(
          (entry) =>
            entry.supersedesSeededPrice === true &&
            alreadyPriced.has(`${entry.provider}:${entry.modelKey}`),
        ),
      );

      const cacheWritesAdded = await ModelCostSeedRepository.fillMissingCacheWriteRates(
        transaction,
        input.cacheWriteFills ?? [],
      );
      const toolRatesAdded = await ModelCostSeedRepository.fillMissingToolRates(
        transaction,
        input.toolRateFills ?? [],
      );

      // A filled gap whose model was priced by the provider fallback until now:
      // auth may still hold that fallback rate, so it is announced like a
      // re-price (identity + version 1, never a rate).
      const filledOverFallback: ModelCostSeedRepricedModel[] = missing
        .filter((entry) => entry.replacesFallbackRate === true)
        .map(({ provider, modelKey }) => ({ provider, modelKey, version: 1 }));

      requireRow(
        await transaction.orm.public.SeedExecution.where({
          name: input.name,
          version: input.version,
        }).updateFirst({ status: SEED_STATUS_COMPLETED, completedAt: new Date(), error: null }),
        'SeedExecution',
      );

      this.logger.log(
        `applyOnce: inserted ${String(missing.length)} price(s) (${String(filledOverFallback.length)} over a fallback rate), superseded ${String(superseded.length)} seeded price(s), added ${String(cacheWritesAdded.length)} missing cache-write rate(s), left the rest of ${String(alreadyPriced.size)} already-priced model(s) untouched for ${input.name} v${String(input.version)}`,
      );
      return {
        outcome: SeedApplyOutcome.APPLIED,
        inserted: missing.length,
        skipped: input.entries.length - missing.length - superseded.length,
        repriced: [...superseded, ...filledOverFallback, ...cacheWritesAdded, ...toolRatesAdded],
      };
    });
  }

  /**
   * Corrects a price an EARLIER seed version wrote, by appending a version.
   *
   * Only a model whose ACTIVE row is still a seeded list price qualifies. An
   * administrator override is never touched (the same invariant
   * `applySyncedRates` keeps), nor is a synced or provider-reported price, nor
   * an identical one. The old row is RETIRED — `isActive: false`,
   * `activeKey: null`, `retiredAt` — exactly as `ModelCostRepository.publish`
   * does, and its rates are never rewritten: a past usage record can still be
   * re-priced with the rates in force when it ran.
   */
  private static async supersedeSeededPrices(
    transaction: PrismaSession,
    entries: readonly ModelCostSeedEntry[],
  ): Promise<ModelCostSeedRepricedModel[]> {
    const repriced: ModelCostSeedRepricedModel[] = [];
    for (const entry of entries) {
      const active = await transaction.orm.public.ModelCostVersion.where({
        activeKey: `${entry.provider}:${entry.modelKey}`,
      }).first();
      if (!ModelCostSeedRepository.isSupersedable(active, entry)) {
        continue;
      }
      const latest = await transaction.orm.public.ModelCostVersion.where({
        provider: entry.provider,
        modelKey: entry.modelKey,
      })
        .select('version')
        .orderBy((version) => version.version.desc())
        .first();
      const version = (latest?.version ?? 0) + 1;
      requireRow(
        await transaction.orm.public.ModelCostVersion.where({ id: active.id }).updateFirst({
          isActive: false,
          activeKey: null,
          retiredAt: new Date(),
        }),
        'ModelCostVersion',
      );
      await transaction.orm.public.ModelCostVersion.create({
        ...ModelCostSeedRepository.seededRow(entry, version),
        costClass: ModelCostSeedRepository.keptCostClass(active.costClass, entry.costClass),
      });
      repriced.push({ provider: entry.provider, modelKey: entry.modelKey, version });
    }
    return repriced;
  }

  /**
   * Adds a cache-write rate where the active price has none, by appending a
   * version that is otherwise a copy of that row: same rates, class, source and
   * override flag, so an administrator's price stays an administrator's price.
   * A row that already names a cache-write rate (zero included), or whose input
   * rate is not the one the new rate was derived from, is left alone.
   */
  private static async fillMissingCacheWriteRates(
    transaction: PrismaSession,
    fills: readonly ModelCostSeedCacheWriteFill[],
  ): Promise<ModelCostSeedRepricedModel[]> {
    const repriced: ModelCostSeedRepricedModel[] = [];
    for (const fill of fills) {
      const { provider, modelKey } = fill;
      const active = await transaction.orm.public.ModelCostVersion.where({
        activeKey: `${provider}:${modelKey}`,
      }).first();
      if (active?.inputPerMillionMicroUsd !== BigInt(fill.inputPerMillionMicroUsd)) {
        continue;
      }
      const changes = ModelCostSeedRepository.missingFromRow(active, fill);
      if (Object.keys(changes).length === 0) {
        continue;
      }
      const latest = await transaction.orm.public.ModelCostVersion.where({ provider, modelKey })
        .select('version')
        .orderBy((version) => version.version.desc())
        .first();
      const version = (latest?.version ?? active.version) + 1;
      requireRow(
        await transaction.orm.public.ModelCostVersion.where({ id: active.id }).updateFirst({
          isActive: false,
          activeKey: null,
          retiredAt: new Date(),
        }),
        'ModelCostVersion',
      );
      const { id: _id, createdAt: _createdAt, effectiveFrom: _effectiveFrom, ...kept } = active;
      await transaction.orm.public.ModelCostVersion.create({ ...kept, ...changes, version });
      repriced.push({ provider, modelKey, version });
    }
    return repriced;
  }

  /** What a fill would add to a row: only empty rates, and a class only ever raised. */
  private static missingFromRow(
    active: ModelCostVersion,
    fill: ModelCostSeedCacheWriteFill,
  ): Partial<ModelCostVersionCreateInput> {
    const costClass =
      fill.minimumCostClass === undefined
        ? active.costClass
        : ModelCostSeedRepository.keptCostClass(active.costClass, fill.minimumCostClass);
    return {
      ...(active.cacheWritePerMillionMicroUsd === null
        ? { cacheWritePerMillionMicroUsd: BigInt(fill.cacheWritePerMillionMicroUsd) }
        : {}),
      ...(fill.longContext !== undefined && active.longContextThresholdTokens === null
        ? ModelCostSeedRepository.longContextInput(fill)
        : {}),
      ...(costClass === active.costClass ? {} : { costClass }),
    };
  }

  /**
   * Adds the per-call search rate and the per-call code-run rate where the active price has none, by appending a
   * version that is otherwise a copy of that row (same rates, class, source and override flag). A rate the row
   * already names, zero included, is kept, and a row with no active price at all is left alone: this never prices a
   * model, it only adds the price of the provider's own web search and code execution to a model that already has
   * a token price.
   */
  private static async fillMissingToolRates(
    transaction: PrismaSession,
    fills: readonly ModelCostSeedToolRateFill[],
  ): Promise<ModelCostSeedRepricedModel[]> {
    const repriced: ModelCostSeedRepricedModel[] = [];
    for (const fill of fills) {
      const { provider, modelKey } = fill;
      const active = await transaction.orm.public.ModelCostVersion.where({
        activeKey: `${provider}:${modelKey}`,
      }).first();
      if (active === null) {
        continue;
      }
      // A rate the row already has (an admin's or an earlier fill) stays; only a missing one is filled.
      const needsSearch = active.searchCallPerUnitMicroUsd === null;
      const needsCode = active.codeRunPerUnitMicroUsd === null;
      if (!needsSearch && !needsCode) {
        continue;
      }
      const latest = await transaction.orm.public.ModelCostVersion.where({ provider, modelKey })
        .select('version')
        .orderBy((version) => version.version.desc())
        .first();
      const version = (latest?.version ?? active.version) + 1;
      requireRow(
        await transaction.orm.public.ModelCostVersion.where({ id: active.id }).updateFirst({
          isActive: false,
          activeKey: null,
          retiredAt: new Date(),
        }),
        'ModelCostVersion',
      );
      const { id: _id, createdAt: _createdAt, effectiveFrom: _effectiveFrom, ...kept } = active;
      await transaction.orm.public.ModelCostVersion.create({
        ...kept,
        version,
        ...(needsSearch
          ? { searchCallPerUnitMicroUsd: BigInt(fill.searchCallPerUnitMicroUsd) }
          : {}),
        ...(needsCode ? { codeRunPerUnitMicroUsd: BigInt(fill.codeRunPerUnitMicroUsd) } : {}),
      });
      repriced.push({ provider, modelKey, version });
    }
    return repriced;
  }

  /** A price correction never opens a model to a plan that could not use it before. */
  private static keptCostClass(current: CostClass, seeded: CostClass): CostClass {
    const order = COST_CLASSES_CHEAPEST_FIRST;
    return order.indexOf(seeded) > order.indexOf(current) ? seeded : current;
  }

  private static isSupersedable(
    active: ModelCostVersion | null,
    entry: ModelCostSeedEntry,
  ): active is ModelCostVersion {
    return (
      active !== null &&
      active.source === ModelCostSource.SEED &&
      !active.isAdminOverride &&
      !ratesAreUnchanged(active, ModelCostSeedRepository.rateInput(entry))
    );
  }

  private static rateInput(entry: ModelCostSeedEntry): ModelCostRateInput {
    return {
      inputPerMillionMicroUsd: toBigInt(entry.inputPerMillionMicroUsd),
      outputPerMillionMicroUsd: toBigInt(entry.outputPerMillionMicroUsd),
      cachedInputPerMillionMicroUsd: toBigInt(entry.cachedInputPerMillionMicroUsd),
      audioInputPerMillionMicroUsd: toBigInt(entry.audioInputPerMillionMicroUsd ?? null),
      cachedAudioInputPerMillionMicroUsd: toBigInt(
        entry.cachedAudioInputPerMillionMicroUsd ?? null,
      ),
      cacheWritePerMillionMicroUsd: toBigInt(entry.cacheWritePerMillionMicroUsd),
      reasoningPerMillionMicroUsd: toBigInt(entry.reasoningPerMillionMicroUsd),
      ...ModelCostSeedRepository.longContextInput(entry),
      imagePerUnitMicroUsd: toBigInt(entry.imagePerUnitMicroUsd ?? null),
      audioPerUnitMicroUsd: toBigInt(entry.audioPerUnitMicroUsd ?? null),
      videoPerUnitMicroUsd: toBigInt(entry.videoPerUnitMicroUsd ?? null),
      toolCallPerUnitMicroUsd: null,
      searchCallPerUnitMicroUsd: null,
      codeRunPerUnitMicroUsd: null,
      ttsPerCharacterMicroUsd: toBigInt(entry.ttsPerCharacterMicroUsd ?? null),
    };
  }

  private static longContextInput(
    entry: Pick<ModelCostSeedEntry, 'longContext'>,
  ): ModelCostLongContextInput {
    const tier = entry.longContext;
    return {
      longContextThresholdTokens: toBigInt(tier?.thresholdTokens ?? null),
      longContextInputPerMillionMicroUsd: toBigInt(tier?.inputPerMillionMicroUsd ?? null),
      longContextCachedInputPerMillionMicroUsd: toBigInt(
        tier?.cachedInputPerMillionMicroUsd ?? null,
      ),
      longContextOutputPerMillionMicroUsd: toBigInt(tier?.outputPerMillionMicroUsd ?? null),
    };
  }

  private static seededRow(
    entry: ModelCostSeedEntry,
    version: number,
  ): ModelCostVersionCreateInput {
    return {
      provider: entry.provider,
      modelKey: entry.modelKey,
      version,
      currency: 'USD',
      ...ModelCostSeedRepository.rateInput(entry),
      costClass: entry.costClass,
      // ESTIMATED, never EXACT: these came off a public price card, not a
      // contract. Matches what `ModelCostService.defaultConfidence` returns
      // for a non-override source.
      confidence: CostConfidence.ESTIMATED,
      source: ModelCostSource.SEED,
      // FALSE on purpose. A later automated sync MAY replace a seeded list
      // price with a fresher one; only a human's explicit override is
      // protected from that.
      isAdminOverride: false,
      isActive: true,
      activeKey: `${entry.provider}:${entry.modelKey}`,
      notes: MODEL_COST_SEED_NOTES,
    };
  }
}
