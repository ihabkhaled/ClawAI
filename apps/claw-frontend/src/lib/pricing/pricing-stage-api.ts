import { cache } from 'react';

import { getAuthServiceOrigin } from '@/lib/pricing/public-pricing-api';
import type { PricingStage } from '@/types/pricing-stage.types';
import { readPricingStage } from '@/utilities/pricing-stage.utility';

// invariant(security): how long one public page render may be held by a slow auth service; it cannot be a setting read from that service.
const STAGE_FETCH_TIMEOUT_MS = 2_000;
const PRICING_STAGE_PATH = '/api/v1/credit/pricing-stage';

/**
 * Server side, for the public pages: whether to say prices are still being tuned, and the Deep
 * research rule once it is in force. Asked once per request. Any failure keeps the notice and says
 * no rule (see `readPricingStage`).
 */
export const fetchPricingStage = cache(async (): Promise<PricingStage> => {
  const unknown = readPricingStage(null);
  try {
    const origin = getAuthServiceOrigin();
    if (origin === null) {
      return unknown;
    }
    const response = await fetch(`${origin}${PRICING_STAGE_PATH}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(STAGE_FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    return response.ok ? readPricingStage(await response.json()) : unknown;
  } catch {
    return unknown;
  }
});

export async function fetchPricingStageNotice(): Promise<boolean> {
  return (await fetchPricingStage()).notice;
}
