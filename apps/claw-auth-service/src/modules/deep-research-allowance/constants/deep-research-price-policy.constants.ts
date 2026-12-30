import { DeepResearchPricePolicyVersion } from '@claw/shared-types';

/**
 * The price rules this image can charge and settle. A version is added only by the release that holds the whole
 * rule: an image that names a version it does not fully have would settle that job wrongly.
 */
// invariant(protocol): what the code can do, not a choice; a settings change must never widen it.
export const DEEP_RESEARCH_IMPLEMENTED_PRICE_POLICIES: readonly number[] = [
  DeepResearchPricePolicyVersion.INCLUDED_OR_BOUGHT,
];

/**
 * The system setting whose presence means the older price rule is over for new jobs. Any stored value counts,
 * even an empty one, and nothing removes it: turning another switch off later closes starts, it never reopens
 * the older rule. No code writes it yet.
 */
export const DEEP_RESEARCH_CUTOVER_SETTING_KEY = 'deep_research.price_policy_cutover_at';

/** Every column that freezes the terms of one attempt, emptied. A new term column of the table goes here too. */
export const DEEP_RESEARCH_NO_FROZEN_TERMS = {
  priceFormula: null,
  grossMarginBps: null,
  maxCostMicroUsd: null,
  finalizationReserveMicroUsd: null,
  acceptedCeilingMicroUsd: null,
  secondCeilingMicroUsd: null,
  grantPeriodKey: null,
  refundThresholdBps: null,
  fullPriceBps: null,
  keepMicroUsd: null,
  successCoverageBps: null,
  cancelTermsVersion: null,
  cancelTermsLanguage: null,
  priceTableSnapshotId: null,
  settleReason: null,
  cancelledAt: null,
} as const;
