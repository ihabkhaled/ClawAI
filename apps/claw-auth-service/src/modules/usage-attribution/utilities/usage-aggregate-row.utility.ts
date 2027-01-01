import { type UsageAggregateRow, type UsageGroupedSums } from '../types/usage-attribution.types';

/** One grouped ledger row as integer counts; a null sum is a zero. */
export function toUsageAggregateRow(
  key: Record<string, string | null>,
  sums: UsageGroupedSums,
): UsageAggregateRow {
  return {
    key,
    requests: sums.requests,
    weightedTokens: sums.weightedTokens ?? 0,
    inputTokens:
      (sums.rawInputTokens ?? 0) + (sums.rawCachedTokens ?? 0) + (sums.rawCacheWriteTokens ?? 0),
    outputTokens: (sums.rawOutputTokens ?? 0) + (sums.rawReasoningTokens ?? 0),
  };
}
