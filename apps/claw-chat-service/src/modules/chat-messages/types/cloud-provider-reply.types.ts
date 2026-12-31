import type { AnthropicMessagesResponse } from './anthropic-message-shape.types';
import type { OllamaChatResponse, OpenAiChatResponse } from './execution.types';
import type { GeminiGenerateContentResponse } from './gemini.types';

/** A cloud provider's reply body, before it is parsed. */
export type CloudProviderReply =
  | OpenAiChatResponse
  | OllamaChatResponse
  | GeminiGenerateContentResponse
  | AnthropicMessagesResponse;
