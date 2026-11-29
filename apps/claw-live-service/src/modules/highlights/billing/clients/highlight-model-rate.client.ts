import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_MODEL_COST_CACHE_MAX_ENTRIES,
  HIGHLIGHT_MODEL_COST_CACHE_MS,
  HIGHLIGHT_MODEL_COST_PATH,
  HIGHLIGHT_MODEL_COST_TIMEOUT_MS,
} from '../constants/highlight-pricing.constants';
import { highlightModelCostSchema } from '../schemas/highlight-model-cost.schema';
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
    const key = JSON.stringify([provider, model]);
    const cached = this.cache.get(key);
    if (cached !== undefined && cached.expiresAt > Date.now()) return cached.rate;
    const rate = await this.fetchRate(provider, model);
    if (rate === null) return null;
    if (this.cache.size >= HIGHLIGHT_MODEL_COST_CACHE_MAX_ENTRIES) this.cache.clear();
    this.cache.set(key, { rate, expiresAt: Date.now() + HIGHLIGHT_MODEL_COST_CACHE_MS });
    return rate;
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
      const { isPriced, isFallbackRate, ...rates } = parsed.data;
      return { rates, isPriced, isFallbackRate };
    } catch {
      this.logger.warn('model price unavailable: routing-service unreachable');
      return null;
    }
  }
}
