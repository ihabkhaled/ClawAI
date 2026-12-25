import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_CATALOG_MAX_MODEL_CHARS,
  HIGHLIGHT_CATALOG_MAX_PROVIDER_CHARS,
} from '../../models/constants/highlight-models.constants';
import {
  HIGHLIGHT_MODEL_COST_BATCH_SIZE,
  HIGHLIGHT_MODEL_COST_CACHE_MAX_ENTRIES,
  HIGHLIGHT_MODEL_COST_CACHE_MS,
  HIGHLIGHT_MODEL_COST_PATH,
  HIGHLIGHT_MODEL_COST_TIMEOUT_MS,
} from '../constants/highlight-pricing.constants';
import {
  highlightModelCostSchema,
  highlightModelCostsSchema,
} from '../schemas/highlight-model-cost.schema';
import { toHighlightModelRate as toRate } from '../utilities/highlight-model-rate.utility';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

/**
 * One model's rates from routing-service, cached for a minute. Null when routing cannot answer: the
 * caller treats that as a temporary failure, never as a free model. A rate is never logged, returned
 * to a client or put in an error (rule 37 item 8).
 */
@Injectable()
export class HighlightModelRateClient {
  private readonly logger = new Logger(HighlightModelRateClient.name);
  private readonly cache = new Map<string, { rate: HighlightModelRate; expiresAt: number }>();

  async find(provider: string, model: string): Promise<HighlightModelRate | null> {
    const cached = this.cached(provider, model);
    if (cached !== null) return cached;
    const rate = await this.fetchRate(provider, model);
    if (rate !== null) this.remember(provider, model, rate);
    return rate;
  }

  /**
   * Reads the rates not yet cached in one request per batch. Best effort: whatever it cannot read
   * (an older routing-service has no such route) is asked for one by one by `find`.
   */
  async prime(
    models: ReadonlyArray<{ readonly provider: string; readonly model: string }>,
  ): Promise<void> {
    const wanted = models.filter(
      ({ provider, model }) =>
        provider.length <= HIGHLIGHT_CATALOG_MAX_PROVIDER_CHARS &&
        model.length <= HIGHLIGHT_CATALOG_MAX_MODEL_CHARS &&
        this.cached(provider, model) === null,
    );
    for (let start = 0; start < wanted.length; start += HIGHLIGHT_MODEL_COST_BATCH_SIZE) {
      await this.primeBatch(wanted.slice(start, start + HIGHLIGHT_MODEL_COST_BATCH_SIZE));
    }
  }

  private async primeBatch(
    batch: ReadonlyArray<{ readonly provider: string; readonly model: string }>,
  ): Promise<void> {
    const base = AppConfig.get().ROUTING_SERVICE_URL;
    try {
      const response = await httpRequest<unknown>({
        url: `${base}${HIGHLIGHT_MODEL_COST_PATH}/snapshots`,
        method: HttpMethod.POST,
        headers: { Authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs: HIGHLIGHT_MODEL_COST_TIMEOUT_MS,
        allowedHosts: declaredHost(base),
        body: { models: batch.map(({ provider, model }) => ({ provider, model })) },
      });
      const parsed = response.ok ? highlightModelCostsSchema.safeParse(response.data) : null;
      if (parsed?.success !== true) {
        this.logger.warn(`model prices unavailable status=${String(response.status)}`);
        return;
      }
      // Matched by the names in the answer, so a short or reordered answer cannot misprice.
      for (const snapshot of parsed.data) {
        this.remember(snapshot.provider, snapshot.model, toRate(snapshot));
      }
    } catch {
      this.logger.warn('model prices unavailable: routing-service unreachable');
    }
  }

  private cached(provider: string, model: string): HighlightModelRate | null {
    const hit = this.cache.get(JSON.stringify([provider, model]));
    return hit !== undefined && hit.expiresAt > Date.now() ? hit.rate : null;
  }

  private remember(provider: string, model: string, rate: HighlightModelRate): void {
    if (this.cache.size >= HIGHLIGHT_MODEL_COST_CACHE_MAX_ENTRIES) this.cache.clear();
    this.cache.set(JSON.stringify([provider, model]), {
      rate,
      expiresAt: Date.now() + HIGHLIGHT_MODEL_COST_CACHE_MS,
    });
  }

  private async fetchRate(provider: string, model: string): Promise<HighlightModelRate | null> {
    const base = AppConfig.get().ROUTING_SERVICE_URL;
    try {
      const response = await httpRequest<unknown>({
        url: `${base}${HIGHLIGHT_MODEL_COST_PATH}/${encodeURIComponent(provider)}/${encodeURIComponent(model)}`,
        method: HttpMethod.GET,
        headers: { Authorization: `Service ${AppConfig.get().INTER_SERVICE_AUTH_TOKEN}` },
        timeoutMs: HIGHLIGHT_MODEL_COST_TIMEOUT_MS,
        allowedHosts: declaredHost(base),
      });
      const parsed = response.ok ? highlightModelCostSchema.safeParse(response.data) : null;
      if (parsed?.success !== true) {
        this.logger.warn(`model price unavailable status=${String(response.status)}`);
        return null;
      }
      return toRate(parsed.data);
    } catch {
      this.logger.warn('model price unavailable: routing-service unreachable');
      return null;
    }
  }
}
