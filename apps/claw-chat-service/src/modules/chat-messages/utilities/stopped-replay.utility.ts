import type { LlmResponse } from '../types/execution.types';
import type { StreamExecutionResult } from '../types/stream-execution.types';
import { estimateTokensFromText } from './token-estimator.utility';

/**
 * The output a stopped replay is billed for: the words shown, plus the thinking the provider counted and never
 * gave as text (the user pays for hidden thinking). Never more than the provider reported for the whole answer.
 */
function stoppedReplayOutputTokens(buffered: LlmResponse, replay: StreamExecutionResult): number {
  const shown = estimateTokensFromText(`${replay.content}${replay.reasoning}`);
  if (buffered.outputTokens === undefined) {
    return shown;
  }
  const hidden = Math.max(
    0,
    (buffered.reasoningTokens ?? 0) - estimateTokensFromText(buffered.reasoning ?? ''),
  );
  return Math.min(buffered.outputTokens, shown + hidden);
}

/**
 * A Stop during the replay of a whole answer: what was shown is what is stored and billed. A tool or search the
 * full answer asked for is dropped, so nothing runs after Stop.
 */
export function stoppedReplayResponse(
  buffered: LlmResponse,
  replay: StreamExecutionResult,
): LlmResponse {
  const {
    toolCalls: _toolCalls,
    requestedTools: _requestedTools,
    finishedForTools: _finishedForTools,
    reasoning: _reasoning,
    reasoningDurationMs: _reasoningDurationMs,
    ...kept
  } = buffered;
  const outputTokens = stoppedReplayOutputTokens(buffered, replay);
  return {
    ...kept,
    content: replay.content,
    ...(replay.reasoning.trim().length > 0 ? { reasoning: replay.reasoning } : {}),
    outputTokens,
    ...(buffered.reasoningTokens === undefined
      ? {}
      : { reasoningTokens: Math.min(buffered.reasoningTokens, outputTokens) }),
    finishReason: 'cancelled',
  };
}
