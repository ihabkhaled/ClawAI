import { calculateCostMicroUsd } from '@claw/shared-utilities';

import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import type { HighlightProviderAnswer } from '../types/highlight-models.types';

/**
 * The output tokens the provider bills: the reported completion plus the hidden thinking it counted
 * only in its total. Null when the provider reported no completion count.
 */
export function highlightBilledOutputTokens(
  answer: Pick<HighlightProviderAnswer, 'outputTokens' | 'unreportedOutputTokens'>,
): number | null {
  return answer.outputTokens === null
    ? null
    : answer.outputTokens + (answer.unreportedOutputTokens ?? 0);
}

/**
 * What the platform paid for one answered call, or null when it cannot be known (no usage reported,
 * or no published price). Unknown is never zero.
 */
export function highlightProviderCostMicroUsd(
  rate: HighlightModelRate | null,
  answer: HighlightProviderAnswer,
): bigint | null {
  const outputTokens = highlightBilledOutputTokens(answer);
  if (answer.inputTokens === null || outputTokens === null) return null;
  if (!rate?.isPriced) return null;
  return BigInt(
    calculateCostMicroUsd(
      {
        inputTokens: answer.inputTokens,
        cachedInputTokens: 0,
        reasoningTokens: 0,
        outputTokens,
        toolCalls: 0,
        searchCalls: 0,
        imageUnits: 0,
      },
      rate.rates,
    ),
  );
}
