import { OPENAI_RESPONSES_PATH } from '../constants/openai-responses.constants';
import type { OpenAiChatRequest } from '../types/execution.types';
import type { VendorServerTools } from '../types/vendor-server-tools.types';
import type { OpenAiResponsesStreamTarget } from '../types/openai-responses-stream.types';
import type { StreamToolCallPayload } from '../types/provider-stream.types';
import { createReasoningAwareResponsesTranslator } from './openai-responses-reasoning.utility';
import { toOpenAiResponsesRequest } from './openai-responses-request.utility';
import { needsOpenAiResponsesApi } from './openai-responses-route.utility';

// Where a streaming Chat Completions body goes: as it is, or translated to
// `/responses` with the translator that turns the events back.
export function openAiStreamTarget(
  provider: string,
  model: string,
  baseUrl: string,
  body: OpenAiChatRequest,
  serverTools?: VendorServerTools,
): OpenAiResponsesStreamTarget {
  return needsOpenAiResponsesApi(provider, model, body, serverTools)
    ? {
        url: `${baseUrl}${OPENAI_RESPONSES_PATH}`,
        body: toOpenAiResponsesRequest(body, serverTools),
        translateEvent: createReasoningAwareResponsesTranslator(),
      }
    : { url: `${baseUrl}/chat/completions`, body };
}

// The buffered translator's rule, for a stream: a blocked reply runs nothing, and
// a cut-off one only the calls whose arguments arrived whole.
export function usableStreamedToolCalls(
  calls: readonly StreamToolCallPayload[],
  finishReason: string | undefined,
): StreamToolCallPayload[] {
  return finishReason === 'content_filter'
    ? []
    : calls.filter((call) => finishReason !== 'length' || hasWholeArguments(call));
}

function hasWholeArguments(call: StreamToolCallPayload): boolean {
  // Only the OpenAI shape reaches here; its arguments are JSON text.
  if (!('function' in call) || typeof call.function.arguments !== 'string') {
    return true;
  }
  try {
    JSON.parse(call.function.arguments);
    return true;
  } catch {
    return false;
  }
}
