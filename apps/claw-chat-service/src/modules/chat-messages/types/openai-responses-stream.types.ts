import type { StreamEventTranslator } from './provider-stream.types';
import type { VendorServerToolUsage } from './vendor-server-tools.types';

/**
 * The Chat Completions chunks the Responses stream translator produces: only the
 * fields `ProviderStreamReader` reads on its OpenAI-SSE path.
 */

/** One `delta.tool_calls[]` entry. `id`, `type` and `name` arrive on the first one only. */
export type OpenAiResponsesToolCallDelta = {
  index: number;
  id?: string;
  type?: 'function';
  function: { name?: string; arguments: string };
};

export type OpenAiResponsesChunkDelta = {
  content?: string;
  reasoning_content?: string;
  tool_calls?: OpenAiResponsesToolCallDelta[];
};

export type OpenAiResponsesFinishReason = 'stop' | 'tool_calls' | 'length' | 'content_filter';

export type OpenAiResponsesChunkUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  completion_tokens_details?: { reasoning_tokens: number };
  server_tool_usage?: VendorServerToolUsage;
};

export type OpenAiResponsesStreamChunk = {
  choices: Array<{
    index: 0;
    delta: OpenAiResponsesChunkDelta;
    finish_reason: OpenAiResponsesFinishReason | null;
  }>;
  usage?: OpenAiResponsesChunkUsage;
};

/** One function call being streamed, keyed by the event's `output_index`. */
export type OpenAiResponsesPendingCall = {
  /** Position among the function calls only: the Chat Completions `index`. */
  index: number;
  /** Argument text already forwarded, so a `done` event adds only what is missing. */
  sentArguments: string;
};

export type OpenAiResponsesStreamState = {
  calls: Map<number, OpenAiResponsesPendingCall>;
  finished: boolean;
};

/**
 * Feed it one parsed Responses SSE event; it returns the Chat Completions chunks
 * that event stands for (often none). THROWS on `error` and `response.failed`.
 */
export type OpenAiResponsesStreamTranslator = (event: unknown) => OpenAiResponsesStreamChunk[];

/** The URL and body a streaming turn is sent with; the translator only for `/responses`. */
export type OpenAiResponsesStreamTarget = {
  url: string;
  body: unknown;
  translateEvent?: StreamEventTranslator;
};
