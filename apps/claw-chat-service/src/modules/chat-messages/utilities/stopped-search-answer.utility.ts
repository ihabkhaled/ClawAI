import type { LlmResponse } from '../types/execution.types';

/**
 * The answer of a turn the user stopped before its search follow-up ran (ADR-227): nothing delivered and nothing
 * more billed. The first reply's usage was recorded at the chokepoint when it ran.
 */
export function stoppedSearchAnswer(first: LlmResponse): LlmResponse {
  return {
    content: '',
    provider: first.provider,
    model: first.model,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 0,
    usedFallback: first.usedFallback,
    finishReason: 'cancelled',
  };
}
