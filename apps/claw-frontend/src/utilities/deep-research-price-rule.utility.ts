import type { DeepResearchPublicRule } from '@/types/pricing-stage.types';
import { formatMicroUsd } from '@/utilities/credit.utility';

// invariant(unit): 10,000 basis points are the whole price.
const BPS_WHOLE = 10_000;

/**
 * The sentences that are true for these shares, in reading order. 10000 = the full price is never
 * charged for part of it; 0 = any use is paid in full. What the job's own price is gets said only
 * when it can be charged whole. The good-result
 * line is left out when it says nothing (0) or repeats the full-price line. The delivered line is
 * about the whole report, so it is true for any share.
 */
export function deepResearchRuleLines(rule: DeepResearchPublicRule): string[] {
  return [
    deepResearchCancelKey(rule),
    ...(rule.optionsPriced === false ? [] : ['billing.deepResearchRule.neverRan']),
    'billing.deepResearchRule.delivered',
    finishedLineKey(rule.fullPriceBps),
    ...(rule.fullPriceBps < BPS_WHOLE ? ['billing.deepResearchRule.jobPrice'] : []),
    ...(rule.goodResultBps > 0 && rule.goodResultBps !== rule.fullPriceBps
      ? ['billing.deepResearchRule.goodResult']
      : []),
    ...(rule.limitMinMicroUsd === undefined ? [] : ['billing.deepResearchRule.price']),
    ...(rule.trialPrices === true ? ['billing.deepResearchRule.trialPrices'] : []),
  ];
}

/** What a cancel costs: the job itself and each option follow the full-price line. */
export function deepResearchCancelKey({ fullPriceBps }: DeepResearchPublicRule): string {
  if (fullPriceBps >= BPS_WHOLE) {
    return 'billing.deepResearchRule.cancel';
  }
  return fullPriceBps <= 0
    ? 'billing.deepResearchRule.cancelAlwaysFull'
    : 'billing.deepResearchRule.cancelUpToFullPrice';
}

/** The shares as the sentences name them, in the reader's own number format. */
export function deepResearchRuleShares(
  rule: DeepResearchPublicRule,
  locale: string,
): Record<'fromPercent' | 'fullPercent' | 'successPercent', string> {
  return {
    fromPercent: formatShare(rule.goodResultBps, locale),
    fullPercent: formatShare(rule.fullPriceBps, locale),
    successPercent: formatShare(rule.deliveredBps, locale),
  };
}

function finishedLineKey(fullPriceBps: number): string {
  if (fullPriceBps >= BPS_WHOLE) {
    return 'billing.deepResearchRule.alwaysExact';
  }
  return fullPriceBps <= 0
    ? 'billing.deepResearchRule.alwaysFull'
    : 'billing.deepResearchRule.upToFullPrice';
}

/** Everything the sentences fill in: the shares, and the amounts when they are known. */
export function deepResearchRuleParams(
  rule: DeepResearchPublicRule,
  locale: string,
): Record<string, string> {
  const { limitMinMicroUsd, limitMaxMicroUsd } = rule;
  return {
    ...deepResearchRuleShares(rule, locale),
    ...(limitMinMicroUsd === undefined || limitMaxMicroUsd === undefined
      ? {}
      : {
          minPrice: formatMicroUsd(limitMinMicroUsd, locale),
          maxPrice: formatMicroUsd(limitMaxMicroUsd, locale),
        }),
  };
}

/** A share in the reader's own number format. */
export function formatShare(bps: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent' }).format(bps / BPS_WHOLE);
}
