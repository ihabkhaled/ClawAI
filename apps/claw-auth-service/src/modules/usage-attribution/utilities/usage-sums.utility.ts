import { type LedgerAggregate, type UsageSums } from '../types/usage-sums.types';

/**
 * Every column an attribution sums. A metered call's only row stores disjoint
 * token slices (fresh input, cached, cache write, visible output, reasoning),
 * so all of them are read and added back to input and output.
 */
export function usageSums(agg: LedgerAggregate): UsageSums {
  return {
    weightedTokens: agg.sum('weightedTokens'),
    rawInputTokens: agg.sum('rawInputTokens'),
    rawCachedTokens: agg.sum('rawCachedTokens'),
    rawCacheWriteTokens: agg.sum('rawCacheWriteTokens'),
    rawOutputTokens: agg.sum('rawOutputTokens'),
    rawReasoningTokens: agg.sum('rawReasoningTokens'),
  };
}
