import type { DeepResearchPublicRule, PricingStage } from '@/types/pricing-stage.types';

// invariant(unit): 10,000 basis points are the whole price.
const BPS_MAX = 10_000;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const isShare = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= BPS_MAX;

const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** The price facts beside the shares. Each is kept only when sound; a wrong one is simply not said. */
function readPrices(record: Record<string, unknown>): Partial<DeepResearchPublicRule> {
  const { limitMinMicroUsd, limitMaxMicroUsd, optionsPriced, trialPrices } = record;
  return {
    ...(isAmount(limitMinMicroUsd) &&
    isAmount(limitMaxMicroUsd) &&
    limitMinMicroUsd <= limitMaxMicroUsd
      ? { limitMinMicroUsd, limitMaxMicroUsd }
      : {}),
    ...(typeof optionsPriced === 'boolean' ? { optionsPriced } : {}),
    ...(typeof trialPrices === 'boolean' ? { trialPrices } : {}),
  };
}

/** Null for anything that is not three sound shares: a page never shows a guessed or old number. */
function readRule(value: unknown): DeepResearchPublicRule | null {
  const { goodResultBps, fullPriceBps, deliveredBps } = asRecord(value);
  return isShare(goodResultBps) &&
    isShare(fullPriceBps) &&
    isShare(deliveredBps) &&
    goodResultBps <= fullPriceBps
    ? { goodResultBps, fullPriceBps, deliveredBps, ...readPrices(asRecord(value)) }
    : null;
}

/**
 * Only a clear "off" from auth-service hides the notice. An older service, an odd answer or anything
 * else keeps it: silently dropping "prices are not final" is the worse mistake of the two.
 */
export function readPricingStage(answer: unknown): PricingStage {
  const record = asRecord(answer);
  return {
    notice: record['notice'] !== false,
    deepResearchRule: readRule(record['deepResearchRule']),
  };
}
