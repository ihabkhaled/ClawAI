import type { LlmResponse, OllamaChatResponse } from '../types/execution.types';
import type { ToolLoopTurnResult } from '../types/ollama-stop.types';

/**
 * A tool-loop turn Stop ended: no text and no tool call, so the loop ends on it. A turn that was never sent counts
 * no prompt either; a sent one leaves the count out, so it is estimated from the prompt.
 */
export function stoppedToolLoopTurn(model: string, sent: boolean): ToolLoopTurnResult {
  return {
    data: {
      model,
      message: { role: 'assistant', content: '' },
      done: true,
      ...(sent ? {} : { prompt_eval_count: 0 }),
    },
    toolCalls: [],
    content: '',
  };
}

/**
 * What a stopped tool loop answers: no text, whatever the last finished turn said while it was asking for a tool.
 * A stopped turn reported nothing, so it counts its prompt (nothing when it was never sent) and no output.
 */
export function stoppedToolLoopResult(
  result: LlmResponse,
  lastData: OllamaChatResponse | undefined,
): LlmResponse {
  return {
    ...result,
    content: '',
    finishReason: 'cancelled',
    inputTokens: lastData?.prompt_eval_count ?? result.inputTokens,
    outputTokens: lastData?.eval_count ?? 0,
  };
}
