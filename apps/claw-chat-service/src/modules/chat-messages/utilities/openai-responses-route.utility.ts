import { OPENAI_PROVIDER } from '../constants/openai-request-shape.constants';
import { OPENAI_RESPONSES_MODEL_PATTERN } from '../constants/openai-responses.constants';
import type { OpenAiChatRequest } from '../types/execution.types';
import { ROLE_TOOL } from '../constants/provider-tool.constants';

// OpenAI itself (not a compatible provider) and gpt-5.6 or later: the models
// whose tool turns Chat Completions refuses.
export function isOpenAiResponsesModel(provider: string, model: string): boolean {
  return (
    provider === OPENAI_PROVIDER && OPENAI_RESPONSES_MODEL_PATTERN.test(model.trim().toLowerCase())
  );
}

// Whether this Chat Completions body must be sent to OpenAI's Responses API
// instead: such a model, and the turn offers tools or carries a tool round (the
// follow-up that drops the catalog still holds the calls and their results).
// Everything else keeps `/chat/completions`.
export function needsOpenAiResponsesApi(
  provider: string,
  model: string,
  body: Pick<OpenAiChatRequest, 'tools' | 'messages'>,
): boolean {
  return (
    isOpenAiResponsesModel(provider, model) &&
    ((body.tools?.length ?? 0) > 0 ||
      body.messages.some(
        (message) => message.role === ROLE_TOOL || (message.tool_calls?.length ?? 0) > 0,
      ))
  );
}
