import { asRecord, readCount, readNestedCount } from '@claw/shared-utilities';

import { type BusinessException } from '../../../common/errors';
import type {
  OpenAiResponsesCollectedOutput,
  OpenAiResponsesTranslatedChoice,
  OpenAiResponsesTranslatedResponse,
  OpenAiResponsesTranslatedUsage,
} from '../types/openai-responses-response.types';
import type { OpenAiToolCallPayload } from '../types/provider-tool.types';
import { readVendorServerToolUsage } from './vendor-server-tools.utility';
import { toProviderHttpFailure } from './provider-http-failure.utility';
import { providerFailureCode } from './runtime-v2-provider-failure.utility';

/**
 * Translates a non-streaming `/v1/responses` body into the Chat Completions
 * response the rest of the pipeline reads.
 *
 * A reply that failed (HTTP 200 with `status: "failed"` or an `error` object)
 * THROWS the same exception a non-2xx would. A body with no `output` array
 * yields no choice, which `parseCloudResponse` already refuses as empty.
 */
export function fromOpenAiResponsesResponse(raw: unknown): OpenAiResponsesTranslatedResponse {
  const response = asRecord(raw);
  const status = response?.['status'];
  const error = asRecord(response?.['error']);
  if (
    error !== undefined ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'queued' ||
    status === 'in_progress'
  ) {
    throw toResponseFailure(error);
  }
  const id = readText(response?.['id']);
  const usage = translateUsage(asRecord(response?.['usage']));
  const output = response?.['output'];
  const serverToolUsage = readVendorServerToolUsage(output);
  return {
    id,
    choices: Array.isArray(output) ? [buildChoice(output, response)] : [],
    ...(usage === undefined ? {} : { usage }),
    ...(serverToolUsage === undefined ? {} : { server_tool_usage: serverToolUsage }),
  };
}

// The error arrives inside a 200, so the HTTP status the shared classifier
// needs (rate limit, retryable outage) is recovered from the error code.
function toResponseFailure(error: Record<string, unknown> | undefined): BusinessException {
  const code = readText(error?.['code']);
  let status = 502;
  if (code === 'rate_limit_exceeded') {
    status = 429;
  } else if (code.startsWith('invalid_')) {
    status = 400;
  }
  return toProviderHttpFailure({
    status,
    body: { error: error ?? {} },
    failureCode: providerFailureCode(status),
    fallbackMessage: 'Provider OPENAI could not generate a response',
  });
}

function buildChoice(
  output: unknown[],
  response: Record<string, unknown> | undefined,
): OpenAiResponsesTranslatedChoice {
  const reason = asRecord(response?.['incomplete_details'])?.['reason'];
  const blocked = reason === 'content_filter';
  const truncated = response?.['status'] === 'incomplete';
  const collected = collectOutput(output);
  const toolCalls = usableToolCalls(collected.toolCalls, truncated, blocked);
  const finishReason = resolveFinishReason(truncated, blocked, toolCalls.length > 0);
  // A refusal is the model's whole answer; left out of `content` the user
  // would get an empty reply.
  const content = collected.text.length > 0 ? collected.text : collected.refusal;
  if (blocked && content.length === 0) {
    return { index: 0, finish_reason: finishReason };
  }
  return {
    index: 0,
    finish_reason: finishReason,
    message: {
      role: 'assistant',
      content,
      ...(collected.refusal.length > 0 ? { refusal: collected.refusal } : {}),
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      ...(toolCalls.length > 0 && collected.reasoningItems.length > 0
        ? { reasoning_items: collected.reasoningItems }
        : {}),
    },
  };
}

function resolveFinishReason(truncated: boolean, blocked: boolean, callsTools: boolean): string {
  if (blocked) {
    return 'content_filter';
  }
  if (truncated) {
    return 'length';
  }
  return callsTools ? 'tool_calls' : 'stop';
}

function collectOutput(output: unknown[]): OpenAiResponsesCollectedOutput {
  const collected: OpenAiResponsesCollectedOutput = {
    text: '',
    refusal: '',
    toolCalls: [],
    reasoningItems: [],
  };
  for (const entry of output) {
    const item = asRecord(entry);
    if (item?.['type'] === 'message') {
      appendMessageParts(item['content'], collected);
    } else if (item?.['type'] === 'function_call') {
      const call = toToolCall(item);
      if (call !== undefined) {
        collected.toolCalls.push(call);
      }
    } else if (item?.['type'] === 'reasoning') {
      collected.reasoningItems.push(item);
    }
  }
  return collected;
}

function appendMessageParts(content: unknown, collected: OpenAiResponsesCollectedOutput): void {
  if (!Array.isArray(content)) {
    return;
  }
  for (const entry of content) {
    const part = asRecord(entry);
    if (part?.['type'] === 'output_text') {
      collected.text += readText(part['text']);
    } else if (part?.['type'] === 'refusal') {
      collected.refusal += readText(part['refusal']);
    }
  }
}

// `call_id`, not the item's own `id`, is what the tool result must answer to.
function toToolCall(item: Record<string, unknown>): OpenAiToolCallPayload | undefined {
  const name = readText(item['name']);
  if (name.length === 0) {
    return undefined;
  }
  const callId = readText(item['call_id']);
  const args = item['arguments'];
  return {
    ...(callId.length > 0 ? { id: callId } : {}),
    type: 'function',
    function: { name, arguments: typeof args === 'string' ? args : '{}' },
  };
}

// A cut-off reply can end halfway through a call's arguments; only complete
// ones may run. A blocked reply runs nothing.
function usableToolCalls(
  calls: OpenAiToolCallPayload[],
  truncated: boolean,
  blocked: boolean,
): OpenAiToolCallPayload[] {
  if (blocked) {
    return [];
  }
  return truncated ? calls.filter((call) => isCompleteJson(call.function.arguments)) : calls;
}

function isCompleteJson(text: string): boolean {
  try {
    return asRecord(JSON.parse(text)) !== undefined;
  } catch {
    return false;
  }
}

// Absent counts stay absent so the shared extractor estimates them; a zero
// here would bill a real call at nothing.
function translateUsage(
  usage: Record<string, unknown> | undefined,
): OpenAiResponsesTranslatedUsage | undefined {
  const prompt = readCount(usage, 'input_tokens');
  const completion = readCount(usage, 'output_tokens');
  if (prompt === undefined || completion === undefined) {
    return undefined;
  }
  const cached = readNestedCount(usage, 'input_tokens_details', 'cached_tokens');
  const reasoning = readNestedCount(usage, 'output_tokens_details', 'reasoning_tokens');
  const cacheWrite = readNestedCount(usage, 'input_tokens_details', 'cache_write_tokens');
  const promptDetails = {
    ...(cached === undefined ? {} : { cached_tokens: cached }),
    ...(cacheWrite === undefined ? {} : { cache_write_tokens: cacheWrite }),
  };
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: readCount(usage, 'total_tokens') ?? prompt + completion,
    ...(Object.keys(promptDetails).length === 0 ? {} : { prompt_tokens_details: promptDetails }),
    ...(reasoning === undefined
      ? {}
      : { completion_tokens_details: { reasoning_tokens: reasoning } }),
  };
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
