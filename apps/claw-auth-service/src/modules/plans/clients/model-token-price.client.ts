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
import { modelTokenPricesSchema } from '../dto/model-token-price.dto';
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
      const parsed = modelTokenPricesSchema.safeParse(response.data);
      if (response.ok && parsed.success) {
        this.cached = { prices: parsed.data, readAt: Date.now() };
        return parsed.data;
      }
      this.logger.error(`list: routing price list refused status=${String(response.status)}`);
    } catch (error) {
      this.logger.error(`list: routing unreachable - ${(error as Error).message}`);
    }
    return this.cached?.prices ?? null;
  }
}
