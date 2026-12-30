import type { LlmResponse } from '../types/execution.types';
import type { StreamExecutionResult } from '../types/stream-execution.types';
import { estimateTokensFromText } from './token-estimator.utility';

/**
 * A Stop during the replay of a whole answer: what was shown is what is stored. The model had produced the whole
 * answer, so its reported usage stays (the native Gemini replay bills the same way). A tool or search the full
 * answer asked for is dropped, so nothing runs after Stop.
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
  return {
    ...kept,
    content: replay.content,
    ...(replay.reasoning.trim().length > 0 ? { reasoning: replay.reasoning } : {}),
    outputTokens: buffered.outputTokens ?? estimateTokensFromText(replay.content),
    finishReason: 'cancelled',
  };
}
