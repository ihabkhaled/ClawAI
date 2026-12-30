import type { DeepResearchPublicRule } from '@/types/pricing-stage.types';

// invariant(unit): 10,000 basis points are the whole price.
const BPS_WHOLE = 10_000;

/**
 * The sentences that are true for these shares, in reading order. 10000 = the full price is never
 * charged for part of an option; 0 = any use in a finished report is paid in full. The good-result
 * line is left out when it says nothing (0) or repeats the full-price line. The delivered line is
 * about the whole report, so it is true for any share.
 */
export function deepResearchRuleLines(rule: DeepResearchPublicRule): string[] {
  return [
    'billing.deepResearchRule.cancel',
    'billing.deepResearchRule.neverRan',
    'billing.deepResearchRule.delivered',
    finishedLineKey(rule.fullPriceBps),
    ...(rule.goodResultBps > 0 && rule.goodResultBps !== rule.fullPriceBps
      ? ['billing.deepResearchRule.goodResult']
      : []),
  ];
}

function finishedLineKey(fullPriceBps: number): string {
  if (fullPriceBps >= BPS_WHOLE) {
    return 'billing.deepResearchRule.alwaysExact';
  }
  return fullPriceBps <= 0
    ? 'billing.deepResearchRule.alwaysFull'
    : 'billing.deepResearchRule.upToFullPrice';
}

/** A share in the reader's own number format. */
export function formatShare(bps: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent' }).format(bps / BPS_WHOLE);
}
