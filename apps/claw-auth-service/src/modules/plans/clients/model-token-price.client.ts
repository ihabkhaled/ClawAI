import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import {
  MODEL_TOKEN_PRICES_CACHE_MS,
  MODEL_TOKEN_PRICES_PATH,
  MODEL_TOKEN_PRICES_TIMEOUT_MS,
} from '../constants/plan-affordability.constants';
import { parseModelTokenPrices } from '../dto/model-token-price.dto';
import { type ModelTokenPrice } from '../types/plan-affordability.types';

/** routing-service's token price list, reused for a short time. */
@Injectable()
export class ModelTokenPriceClient {
  private readonly logger = new Logger(ModelTokenPriceClient.name);
  private cached: { prices: ModelTokenPrice[]; readAt: number } | null = null;

  /** null = never read. A failed refresh answers the last list, so a short outage changes nothing. */
  async list(): Promise<ModelTokenPrice[] | null> {
    if (this.cached !== null && Date.now() - this.cached.readAt < MODEL_TOKEN_PRICES_CACHE_MS) {
      return this.cached.prices;
    }
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}${MODEL_TOKEN_PRICES_PATH}`,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MODEL_TOKEN_PRICES_TIMEOUT_MS,
      });
      const prices = response.ok ? parseModelTokenPrices(response.data) : null;
      if (prices !== null) {
        this.cached = { prices, readAt: Date.now() };
        return prices;
      }
      this.logger.error(
        `list: no usable price list from routing status=${String(response.status)}`,
      );
    } catch (error) {
      this.logger.error(`list: routing unreachable - ${(error as Error).message}`);
    }
    return this.cached?.prices ?? null;
  }
}
