import { Injectable, Logger } from '@nestjs/common';
import { PAYG_RATE_CACHE_PREFIX, PAYG_RATE_CACHE_TTL_SECONDS } from '@claw/shared-constants';
import { HttpMethod, type ModelCostRates } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  MODEL_COST_PATH_PREFIX,
  MODEL_COST_TIMEOUT_MS,
  RATE_CACHE_SCAN_COUNT,
  RATE_CACHE_SCAN_MAX_ITERATIONS,
} from '../constants/credit.constants';
import {
  type ModelCostResponse,
  modelCostResponseSchema,
} from '../schemas/model-cost-response.schema';
import { type PaygRateSnapshot } from '../types/credit.types';
import { canonicalRateModelId, rateModelFamily } from '../utilities/model-rate-cache-key.utility';
import { hasPublishedPriceList, priceListProvider } from '../utilities/payg-classification.utility';

/**
 * What one model costs, learned from routing-service over cached internal HTTP
 * (ADR-079).
 *
 * auth-service must not own model prices — routing-service does, and a second
 * copy would drift — but it cannot meter PAYG credit without them either. So it
 * reads them, caches them for PAYG_RATE_CACHE_TTL_SECONDS, and has the cache
 * busted by the `routing.model_cost.published` consumer so a repriced model
 * takes effect at once instead of up to five minutes later.
 *
 * FAILS CLOSED. `null` means "we do not know what this costs", and the caller
 * refuses the request with PAYG_PRICING_UNAVAILABLE. The alternative —
 * proceeding unpriced — turns a routing-service outage into unbounded provider
 * spend, which is the single most expensive way this feature could fail.
 */
@Injectable()
export class ModelRateClient {
  private readonly logger = new Logger(ModelRateClient.name);

  constructor(private readonly redis: RedisService) {}

  /**
   * A provider priced from a published list (Ollama cloud) is read under that list, and a stand-in rate there is
   * answered as UNPRICED: its cost is recorded as unknown, never as another model's price.
   */
  async findRate(
    requestedProvider: string,
    requestedModel: string,
  ): Promise<PaygRateSnapshot | null> {
    const provider = priceListProvider(requestedProvider);
    const rate = await this.findListedRate(provider, requestedModel);
    const mustBeListed = hasPublishedPriceList(requestedProvider) || provider !== requestedProvider;
    return mustBeListed && rate?.isFallbackRate === true ? { ...rate, isPriced: false } : rate;
  }

  private async findListedRate(
    provider: string,
    requestedModel: string,
  ): Promise<PaygRateSnapshot | null> {
    // One id for the cache AND the fetch, so a `models/x`, `x:batch` or `x~latest`
    // request shares one entry with `x` and one published price busts them all.
    const model = canonicalRateModelId(requestedModel);
    this.logger.debug(`findRate: provider=${provider} model=${model}`);
    const cached = await this.readCache(provider, model);
    if (cached !== null) {
      return cached;
    }
    const fetched = await this.fetchRate(provider, model);
    if (fetched === null) {
      return null;
    }
    await this.writeCache(provider, model, fetched);
    return ModelRateClient.toSnapshot(fetched);
  }

  /**
   * Drops a model's cached rate AND every alias variant of it (dated snapshots,
   * `models/` prefixed, `:batch`, `~` pointers), because routing prices those
   * off the same row. Called by the price-published consumer.
   */
  async invalidate(provider: string, model: string): Promise<void> {
    const family = rateModelFamily(model);
    this.logger.log(`invalidate: dropping cached rates provider=${provider} family=${family}`);
    let failure: string | null = null;
    try {
      const result = await this.redis.deleteByPrefixChecked(
        ModelRateClient.cacheKey(provider, family),
        RATE_CACHE_SCAN_MAX_ITERATIONS,
        RATE_CACHE_SCAN_COUNT,
      );
      if (!result.complete) {
        failure = 'prefix scan hit its iteration bound';
      }
    } catch (error) {
      failure = `prefix scan failed: ${(error as Error).message}`;
    }
    if (failure === null) {
      return;
    }
    // Stale-low rates fail OPEN on a money path, so this is an error, not a
    // warning. Drop every key we can name without a scan, then throw so the
    // event is retried instead of silently acknowledged.
    this.logger.error(
      `invalidate: INCOMPLETE provider=${provider} family=${family} - ${failure}; ` +
        'dated variants may serve a stale price until the TTL expires',
    );
    await Promise.all(
      [canonicalRateModelId(model), family, model.trim()].map((id) =>
        this.redis.del(ModelRateClient.cacheKey(provider, id)),
      ),
    );
    throw new Error(`rate cache invalidation incomplete for ${provider}:${family}`);
  }

  private async fetchRate(provider: string, model: string): Promise<ModelCostResponse | null> {
    const url = `${AppConfig.get().ROUTING_SERVICE_URL}${MODEL_COST_PATH_PREFIX}/${encodeURIComponent(provider)}/${encodeURIComponent(model)}`;
    try {
      const response = await httpRequest<unknown>({
        url,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MODEL_COST_TIMEOUT_MS,
      });
      if (!response.ok) {
        this.logger.error(`fetchRate: routing status=${String(response.status)} — failing closed`);
        return null;
      }
      const parsed = modelCostResponseSchema.safeParse(response.data);
      if (!parsed.success) {
        this.logger.error('fetchRate: routing response failed schema check — failing closed');
        return null;
      }
      return parsed.data;
    } catch (error) {
      this.logger.error(`fetchRate: routing unreachable — ${(error as Error).message}`);
      return null;
    }
  }

  private async readCache(provider: string, model: string): Promise<PaygRateSnapshot | null> {
    try {
      const raw = await this.redis.get(ModelRateClient.cacheKey(provider, model));
      if (raw === null) {
        return null;
      }
      const parsed = modelCostResponseSchema.safeParse(JSON.parse(raw));
      // A cache entry written by an older build can no longer be trusted to
      // price a request. Treat it as a miss and re-read rather than repairing
      // it in place — a partially-understood rate is worse than none.
      return parsed.success ? ModelRateClient.toSnapshot(parsed.data) : null;
    } catch (error) {
      this.logger.warn(`readCache: unusable cache entry — ${(error as Error).message}`);
      return null;
    }
  }

  private async writeCache(
    provider: string,
    model: string,
    payload: ModelCostResponse,
  ): Promise<void> {
    try {
      await this.redis.set(
        ModelRateClient.cacheKey(provider, model),
        JSON.stringify(payload),
        PAYG_RATE_CACHE_TTL_SECONDS,
      );
    } catch (error) {
      // A cache write failure must not fail the request — the rate is already
      // in hand and correct. It only costs the next caller another HTTP hop.
      this.logger.warn(`writeCache: could not cache rate — ${(error as Error).message}`);
    }
  }

  private static cacheKey(provider: string, model: string): string {
    return `${PAYG_RATE_CACHE_PREFIX}${provider}:${model}`;
  }

  private static toSnapshot(payload: ModelCostResponse): PaygRateSnapshot {
    const rates: ModelCostRates = {
      provider: payload.provider,
      model: payload.model,
      version: payload.version,
      currency: payload.currency,
      inputPerMillionMicroUsd: payload.inputPerMillionMicroUsd,
      outputPerMillionMicroUsd: payload.outputPerMillionMicroUsd,
      cachedInputPerMillionMicroUsd: payload.cachedInputPerMillionMicroUsd,
      audioInputPerMillionMicroUsd: payload.audioInputPerMillionMicroUsd,
      cachedAudioInputPerMillionMicroUsd: payload.cachedAudioInputPerMillionMicroUsd,
      cacheWritePerMillionMicroUsd: payload.cacheWritePerMillionMicroUsd,
      reasoningPerMillionMicroUsd: payload.reasoningPerMillionMicroUsd,
      imagePerUnitMicroUsd: payload.imagePerUnitMicroUsd,
      audioPerUnitMicroUsd: payload.audioPerUnitMicroUsd,
      videoPerUnitMicroUsd: payload.videoPerUnitMicroUsd,
      toolCallPerUnitMicroUsd: payload.toolCallPerUnitMicroUsd,
      searchCallPerUnitMicroUsd: payload.searchCallPerUnitMicroUsd,
      codeRunPerUnitMicroUsd: payload.codeRunPerUnitMicroUsd,
      ttsPerCharacterMicroUsd: payload.ttsPerCharacterMicroUsd,
      longContextThresholdTokens: payload.longContextThresholdTokens,
      longContextInputPerMillionMicroUsd: payload.longContextInputPerMillionMicroUsd,
      longContextCachedInputPerMillionMicroUsd: payload.longContextCachedInputPerMillionMicroUsd,
      longContextOutputPerMillionMicroUsd: payload.longContextOutputPerMillionMicroUsd,
      costClass: payload.costClass,
      isAdminOverride: payload.isAdminOverride,
      effectiveFrom: payload.effectiveFrom,
      lastVerifiedAt: payload.lastVerifiedAt,
      source: payload.source,
    };
    return {
      rates,
      isPriced: payload.isPriced,
      isLocalComputeFallback: ModelRateClient.looksLikeLocalFallback(payload),
      isFallbackRate: payload.isFallbackRate,
    };
  }

  /**
   * Detects routing-service's local-compute zero-rate answer.
   *
   * Two independent signals, because either one alone can be defeated. A
   * non-null `localComputeOwnership` is the explicit marker; "claims to be
   * priced, at a rate of zero on both sides" is the SHAPE of that answer and
   * catches it even if the marker is ever dropped from the payload. For a
   * metered provider both mean the same thing: block, never bill zero.
   *
   * "Zero on both sides" means EVERY billable side, per-unit ones included. A
   * per-image, per-second or per-character row (dall-e, gpt-image-1, a
   * transcription or speech model) legitimately carries zero token rates, since
   * its money is in the unit column, and must not be mistaken for a free local
   * answer and refused.
   */
  private static looksLikeLocalFallback(payload: ModelCostResponse): boolean {
    return payload.localComputeOwnership !== null
      ? true
      : payload.isPriced &&
          (payload.inputPerMillionMicroUsd ?? 0) === 0 &&
          (payload.outputPerMillionMicroUsd ?? 0) === 0 &&
          (payload.imagePerUnitMicroUsd ?? 0) === 0 &&
          (payload.audioPerUnitMicroUsd ?? 0) === 0 &&
          (payload.videoPerUnitMicroUsd ?? 0) === 0 &&
          (payload.ttsPerCharacterMicroUsd ?? 0) === 0;
  }
}
