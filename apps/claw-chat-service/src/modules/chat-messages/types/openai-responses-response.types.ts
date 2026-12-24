import type { OpenAiChatMessage, OpenAiChatUsage } from './execution.types';
import type { OpenAiToolCallPayload } from './provider-tool.types';
import type { VendorServerToolUsage } from './vendor-server-tools.types';

/**
 * A `/v1/responses` reply rendered as the Chat Completions response
 * `parseCloudResponse` reads. Assignable to `OpenAiChatResponse`.
 */

export type OpenAiResponsesTranslatedMessage = OpenAiChatMessage & {
  content: string;
  tool_calls?: OpenAiToolCallPayload[];
  refusal?: string;
  /**
   * The raw `reasoning` output items of a turn that called tools, in order.
   * OpenAI asks for them back with the tool results. The parser ignores this.
   */
  reasoning_items?: Array<Record<string, unknown>>;
};

export type OpenAiResponsesTranslatedUsage = OpenAiChatUsage & {
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  completion_tokens_details?: { reasoning_tokens: number };
};

export type OpenAiResponsesTranslatedChoice = {
  index: number;
  /** Absent when the reply was blocked and nothing came through. */
  message?: OpenAiResponsesTranslatedMessage;
  finish_reason: string;
};

export type OpenAiResponsesTranslatedResponse = {
  id: string;
  choices: OpenAiResponsesTranslatedChoice[];
  usage?: OpenAiResponsesTranslatedUsage;
  /** The vendor's own tool calls and cited pages; absent when none ran. */
  server_tool_usage?: VendorServerToolUsage;
};

/** The `output[]` items of one reply, sorted by what the translation does with them. */
export type OpenAiResponsesCollectedOutput = {
  text: string;
  refusal: string;
  toolCalls: OpenAiToolCallPayload[];
  reasoningItems: Array<Record<string, unknown>>;
};
