import { HttpMethod } from '@claw/shared-types';
import { httpRequest } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader } from '../../../common/utilities';
import type { VendorToolRates } from '../../vendor-tools/types/vendor-tool.types';
import {
  MODEL_EXPOSURE_CACHE_TTL_MS,
  MODEL_EXPOSURE_TIMEOUT_MS,
} from '../constants/model-exposure.constants';
import { costClassKey } from '../utilities/model-cost-class-key.utility';

const rateColumn = z.number().int().nonnegative().nullable().optional();

// The same routing answer auth-service prices a hold from: only the columns a vendor tool needs (code runs have their own column, apart from plugin tool turns).
const priceRowSchema = z.object({
  isPriced: z.boolean(),
  isFallbackRate: z.boolean().default(false),
  inputPerMillionMicroUsd: rateColumn,
  searchCallPerUnitMicroUsd: rateColumn,
  codeRunPerUnitMicroUsd: rateColumn,
});

/** The model's own price row as far as vendor tools are concerned. */
export interface VendorToolPriceRow {
  rates: VendorToolRates;
  /** Micro-USD per million input tokens; null when unknown (then no tool is sent: the hold could not be sized). */
  inputPerMillionMicroUsd: number | null;
}

const NO_PRICE: VendorToolPriceRow = {
  rates: { searchCallMicroUsd: null, codeRunMicroUsd: null },
  inputPerMillionMicroUsd: null,
};

/**
 * Reads the tool prices of one model from routing, the place auth-service reads them from, so the amount we hold is
 * the amount it settles. Fails CLOSED: a model with no price row of its own (the provider's dearest stand-in does not
 * count), an unreachable routing or a bad answer all return no price, and a tool with no price is never sent.
 * Cached for the same short time as the model gate, so an admin's new price applies within a minute.
 */
export class VendorToolRatesClient {
  private static readonly cache = new Map<string, { row: VendorToolPriceRow; expiresAt: number }>();

  async read(provider: string, model: string): Promise<VendorToolPriceRow> {
    const key = costClassKey(provider, model);
    const now = Date.now();
    const hit = VendorToolRatesClient.cache.get(key);
    if (hit !== undefined && hit.expiresAt > now) {
      return hit.row;
    }
    const row = await this.fetchRow(provider, model);
    VendorToolRatesClient.cache.set(key, { row, expiresAt: now + MODEL_EXPOSURE_CACHE_TTL_MS });
    return row;
  }

  private async fetchRow(provider: string, model: string): Promise<VendorToolPriceRow> {
    try {
      const response = await httpRequest<unknown>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}/api/v1/internal/router-models/costs/${encodeURIComponent(provider)}/${encodeURIComponent(model)}`,
        method: HttpMethod.GET,
        headers: { Authorization: buildInterServiceAuthHeader() },
        timeoutMs: MODEL_EXPOSURE_TIMEOUT_MS,
      });
      const parsed = response.ok ? priceRowSchema.safeParse(response.data) : null;
      if (
        parsed === null ||
        !parsed.success ||
        !parsed.data.isPriced ||
        parsed.data.isFallbackRate
      ) {
        return NO_PRICE;
      }
      return {
        rates: {
          searchCallMicroUsd: parsed.data.searchCallPerUnitMicroUsd ?? null,
          codeRunMicroUsd: parsed.data.codeRunPerUnitMicroUsd ?? null,
        },
        inputPerMillionMicroUsd: parsed.data.inputPerMillionMicroUsd ?? null,
      };
    } catch {
      return NO_PRICE;
    }
  }

  static invalidateAll(): void {
    VendorToolRatesClient.cache.clear();
  }
}
