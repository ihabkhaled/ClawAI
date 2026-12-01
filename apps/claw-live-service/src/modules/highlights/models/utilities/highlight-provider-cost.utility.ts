import { calculateCostMicroUsd } from '@claw/shared-utilities';

import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import type { HighlightProviderAnswer } from '../types/highlight-models.types';

/**
 * What the platform paid for one answered call, or null when it cannot be known (no usage reported,
 * or no published price). Unknown is never zero.
 */
export function highlightProviderCostMicroUsd(
  rate: HighlightModelRate | null,
  answer: HighlightProviderAnswer,
): bigint | null {
  if (answer.inputTokens === null || answer.outputTokens === null) return null;
  if (!rate?.isPriced) return null;
  return BigInt(
    calculateCostMicroUsd(
      {
        inputTokens: answer.inputTokens,
        cachedInputTokens: 0,
        reasoningTokens: 0,
        outputTokens: answer.outputTokens + (answer.unreportedOutputTokens ?? 0),
        toolCalls: 0,
        searchCalls: 0,
        imageUnits: 0,
      },
      rate.rates,
    ),
  );
}
