// Translates OpenAI Responses SSE events into the Chat Completions chunks
// `ProviderStreamReader` already reads, so nothing past the OpenAI boundary
// knows which API answered.
//
// Errors are THROWN, never turned into a chunk: the reader has no error frame,
// so an `{ error }` chunk would be dropped and the turn would read as an empty
// answer.

import { readCount, readNestedCount } from '@claw/shared-utilities';

import type { BusinessException } from '../../../common/errors';
import type {
  OpenAiResponsesChunkDelta,
  OpenAiResponsesChunkUsage,
  OpenAiResponsesFinishReason,
  OpenAiResponsesStreamChunk,
  OpenAiResponsesStreamState,
  OpenAiResponsesStreamTranslator,
} from '../types/openai-responses-stream.types';
import { readVendorServerToolUsage } from './vendor-server-tools.utility';
import { toProviderHttpFailure } from './provider-http-failure.utility';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function deltaChunk(delta: OpenAiResponsesChunkDelta): OpenAiResponsesStreamChunk {
  return { choices: [{ index: 0, delta, finish_reason: null }] };
}

function textChunks(
  field: 'content' | 'reasoning_content',
  value: unknown,
): OpenAiResponsesStreamChunk[] {
  const text = asString(value);
  return text === undefined || text.length === 0 ? [] : [deltaChunk({ [field]: text })];
}

/** The first chunk of a call: it carries the `call_id` the tool result must echo. */
function openCall(
  state: OpenAiResponsesStreamState,
  outputIndex: number,
  item: Record<string, unknown>,
): OpenAiResponsesStreamChunk {
  const index = state.calls.size;
  const initial = asString(item['arguments']) ?? '';
  state.calls.set(outputIndex, { index, sentArguments: initial });
  const id = asString(item['call_id']);
  return deltaChunk({
    tool_calls: [
      {
        index,
        ...(id === undefined ? {} : { id }),
        type: 'function',
        function: { name: asString(item['name']) ?? '', arguments: initial },
      },
    ],
  });
}

function appendArguments(
  state: OpenAiResponsesStreamState,
  outputIndex: unknown,
  fragment: string,
): OpenAiResponsesStreamChunk[] {
  const call = typeof outputIndex === 'number' ? state.calls.get(outputIndex) : undefined;
  if (call === undefined || fragment.length === 0) {
    return [];
  }
  call.sentArguments += fragment;
  return [deltaChunk({ tool_calls: [{ index: call.index, function: { arguments: fragment } }] })];
}

/**
 * A `done` event repeats the whole argument string. Only the part no delta
 * delivered is forwarded, because the reader concatenates what it receives.
 */
function completeArguments(
  state: OpenAiResponsesStreamState,
  outputIndex: unknown,
  full: unknown,
): OpenAiResponsesStreamChunk[] {
  const call = typeof outputIndex === 'number' ? state.calls.get(outputIndex) : undefined;
  const text = asString(full);
  return text?.startsWith(call?.sentArguments ?? '') === true
    ? appendArguments(state, outputIndex, text.slice(call?.sentArguments.length ?? 0))
    : [];
}

function readOutputItem(
  state: OpenAiResponsesStreamState,
  event: Record<string, unknown>,
): OpenAiResponsesStreamChunk[] {
  const item = asRecord(event['item']);
  const outputIndex = event['output_index'];
  if (item?.['type'] !== 'function_call' || typeof outputIndex !== 'number') {
    return [];
  }
  return state.calls.has(outputIndex)
    ? completeArguments(state, outputIndex, item['arguments'])
    : [openCall(state, outputIndex, item)];
}

/** Absent counts stay absent: "not reported" is not a measured zero (billing). */
function toChunkUsage(usage: Record<string, unknown>): OpenAiResponsesChunkUsage {
  const input = readCount(usage, 'input_tokens');
  const output = readCount(usage, 'output_tokens');
  const total = readCount(usage, 'total_tokens');
  const cached = readNestedCount(usage, 'input_tokens_details', 'cached_tokens');
  const reasoning = readNestedCount(usage, 'output_tokens_details', 'reasoning_tokens');
  const cacheWrite = readNestedCount(usage, 'input_tokens_details', 'cache_write_tokens');
  const promptDetails = {
    ...(cached === undefined ? {} : { cached_tokens: cached }),
    ...(cacheWrite === undefined ? {} : { cache_write_tokens: cacheWrite }),
  };
  return {
    ...(input === undefined ? {} : { prompt_tokens: input }),
    ...(output === undefined ? {} : { completion_tokens: output }),
    ...(total === undefined ? {} : { total_tokens: total }),
    ...(Object.keys(promptDetails).length === 0 ? {} : { prompt_tokens_details: promptDetails }),
    ...(reasoning === undefined
      ? {}
      : { completion_tokens_details: { reasoning_tokens: reasoning } }),
  };
}

/** The finish chunk, then the usage chunk: the order `include_usage` produces. */
function finish(
  state: OpenAiResponsesStreamState,
  response: Record<string, unknown> | null,
  finishReason: OpenAiResponsesFinishReason,
): OpenAiResponsesStreamChunk[] {
  state.finished = true;
  const chunks: OpenAiResponsesStreamChunk[] = [
    { choices: [{ index: 0, delta: {}, finish_reason: finishReason }] },
  ];
  const usage = asRecord(response?.['usage']);
  if (usage !== null) {
    const serverToolUsage = readVendorServerToolUsage(response?.['output']);
    chunks.push({
      choices: [],
      usage: {
        ...toChunkUsage(usage),
        ...(serverToolUsage === undefined ? {} : { server_tool_usage: serverToolUsage }),
      },
    });
  }
  return chunks;
}

function incompleteReason(response: Record<string, unknown> | null): OpenAiResponsesFinishReason {
  return asRecord(response?.['incomplete_details'])?.['reason'] === 'content_filter'
    ? 'content_filter'
    : 'length';
}

/**
 * The stream already answered 200, so the status is implied by the error code.
 * The shared classifier then treats it like any other provider failure (rate
 * limit, exhausted credit, URL redaction).
 */
function streamFailure(error: Record<string, unknown> | null): BusinessException {
  const code = asString(error?.['code']);
  let status = 400;
  if (code === 'rate_limit_exceeded' || code === 'insufficient_quota') {
    status = 429;
  } else if (code === undefined || code === 'server_error' || code === 'vector_store_timeout') {
    status = 502;
  }
  return toProviderHttpFailure({
    status,
    body: { error: { code, message: asString(error?.['message']) } },
    failureCode: 'STREAM_PROVIDER_REQUEST_FAILED',
    fallbackMessage: 'Provider OpenAI failed while streaming the response',
  });
}

function translate(
  state: OpenAiResponsesStreamState,
  event: Record<string, unknown>,
): OpenAiResponsesStreamChunk[] {
  switch (event['type']) {
    // A refusal is the model's answer; dropping it would show an empty reply.
    case 'response.output_text.delta':
    case 'response.refusal.delta':
      return textChunks('content', event['delta']);
    case 'response.reasoning_summary_text.delta':
    case 'response.reasoning_text.delta':
      return textChunks('reasoning_content', event['delta']);
    case 'response.output_item.added':
    case 'response.output_item.done':
      return readOutputItem(state, event);
    case 'response.function_call_arguments.delta':
      return appendArguments(state, event['output_index'], asString(event['delta']) ?? '');
    case 'response.function_call_arguments.done':
      return completeArguments(state, event['output_index'], event['arguments']);
    case 'response.completed':
      return finish(
        state,
        asRecord(event['response']),
        state.calls.size > 0 ? 'tool_calls' : 'stop',
      );
    case 'response.incomplete': {
      const response = asRecord(event['response']);
      return finish(state, response, incompleteReason(response));
    }
    case 'response.failed':
      throw streamFailure(asRecord(asRecord(event['response'])?.['error']));
    case 'error':
      // Documented flat (`code`, `message`); some gateways nest it under `error`.
      throw streamFailure(asRecord(event['error']) ?? event);
    default:
      return [];
  }
}

/** One translator per provider stream: it remembers which tool calls are open. */
export function createOpenAiResponsesStreamTranslator(): OpenAiResponsesStreamTranslator {
  const state: OpenAiResponsesStreamState = {
    calls: new Map(),
    finished: false,
  };
  return (event: unknown): OpenAiResponsesStreamChunk[] => {
    const record = asRecord(event);
    return record === null || state.finished ? [] : translate(state, record);
  };
}
