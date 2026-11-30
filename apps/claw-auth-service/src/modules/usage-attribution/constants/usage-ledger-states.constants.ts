import { WeightedUsageState } from '../../../generated/prisma';

/**
 * Ledger states an attribution counts. The same states the quota meter sums,
 * so the breakdown and the day/week/month windows add up to the same ledger.
 */
export const USAGE_COUNTED_STATES: WeightedUsageState[] = [
  WeightedUsageState.RESERVED,
  WeightedUsageState.FINALIZED,
];

/**
 * Every column an attribution sums. A metered call's only row stores disjoint
 * token slices (fresh input, cached, cache write, visible output, reasoning),
 * so all of them are read and added back to input and output.
 */
export const USAGE_SUMMED_COLUMNS = {
  weightedTokens: true,
  rawInputTokens: true,
  rawCachedTokens: true,
  rawCacheWriteTokens: true,
  rawOutputTokens: true,
  rawReasoningTokens: true,
} as const;
