// Chat Completions request body -> OpenAI Responses request body. gpt-5.6 and
// later refuse function tools on `/v1/chat/completions`, so those turns are
// translated here, at the provider boundary; nothing upstream changes.
//
// Pure: no I/O, no logger, no vendor SDK.

import type { OpenAiChatMessage, OpenAiContentPart } from '../types/execution.types';
import type { OpenAiToolCallPayload, OpenAiToolSpec } from '../types/provider-tool.types';
import type {
  OpenAiChatResponseFormat,
  OpenAiResponsesContentPart,
  OpenAiResponsesFunctionTool,
  OpenAiResponsesInputItem,
  OpenAiResponsesReasoningItem,
  OpenAiResponsesRequest,
  OpenAiResponsesSourceBody,
  OpenAiResponsesTextFormat,
} from '../types/openai-responses-request.types';
import {
  OPENAI_RESPONSES_DATA_URL_PATTERN,
  OPENAI_RESPONSES_FILE_BASENAME,
  OPENAI_RESPONSES_MIN_OUTPUT_TOKENS,
} from '../constants/openai-responses-request.constants';
import { ROLE_ASSISTANT, ROLE_TOOL } from '../constants/provider-tool.constants';
import type { VendorServerTools } from '../types/vendor-server-tools.types';
import { buildVendorServerToolEntries, vendorMaxToolCalls } from './vendor-server-tools.utility';

// `serverTools` adds the vendor's own tools (web search, code) beside the function tools.
// For xAI the request carries no reasoning or service tier: neither is documented there.
export function toOpenAiResponsesRequest(
  body: OpenAiResponsesSourceBody,
  serverTools?: VendorServerTools,
): OpenAiResponsesRequest {
  const request: OpenAiResponsesRequest = {
    model: body.model,
    input: body.messages.flatMap((message) => toInputItems(message)),
    stream: body.stream,
    // Chat Completions kept nothing by default; Responses stores by default.
    store: false,
  };
  const functionTools = (body.tools ?? []).map((tool) => toFunctionTool(tool));
  const vendorTools = serverTools === undefined ? [] : buildVendorServerToolEntries(serverTools);
  if (functionTools.length > 0 || vendorTools.length > 0) {
    request.tools = [...functionTools, ...vendorTools];
    if (functionTools.length > 0 && body.tool_choice !== undefined) {
      request.tool_choice = body.tool_choice;
    }
  }
  const maxToolCalls =
    vendorTools.length > 0 && serverTools !== undefined
      ? vendorMaxToolCalls(serverTools)
      : undefined;
  if (maxToolCalls !== undefined) {
    request.max_tool_calls = maxToolCalls;
  }
  const cap = body.max_completion_tokens ?? body.max_tokens;
  if (cap !== undefined) {
    request.max_output_tokens = Math.max(cap, OPENAI_RESPONSES_MIN_OUTPUT_TOKENS);
  }
  const isGrok = serverTools?.vendor === 'GROK';
  const effort = body.reasoning_effort ?? body.reasoning?.effort;
  if (effort !== undefined && !isGrok) {
    request.reasoning = { effort };
  }
  if (body.response_format !== undefined) {
    request.text = { format: toTextFormat(body.response_format) };
  }
  if (body.temperature !== undefined) {
    request.temperature = body.temperature;
  }
  if (body.service_tier !== undefined && !isGrok) {
    request.service_tier = body.service_tier;
  }
  // `stream_options` is dropped: a Responses stream always ends with usage.
  return request;
}

// One Chat message is zero or more items. An assistant turn that called tools
// becomes: its reasoning (if carried), its text (if any), then one
// `function_call` per call. Every call precedes every output, which the API
// requires for parallel calls.
function toInputItems(message: OpenAiChatMessage): OpenAiResponsesInputItem[] {
  if (message.role === ROLE_TOOL) {
    return [
      {
        type: 'function_call_output',
        call_id: message.tool_call_id ?? '',
        output: joinText(message.content),
      },
    ];
  }
  if (message.role !== ROLE_ASSISTANT) {
    return [{ role: message.role, content: toContent(message.content) }];
  }
  const text = joinText(message.content);
  const calls = message.tool_calls ?? [];
  if (calls.length === 0) {
    return [{ role: message.role, content: text }];
  }
  // Each call keeps its own reasoning in front of it: the order the model produced.
  const seen = new Set<string>();
  const [first = [], ...rest] = calls.map((call): OpenAiResponsesInputItem[] => [
    ...readReasoningItems(call, seen),
    {
      type: 'function_call',
      call_id: call.id ?? '',
      name: call.function.name,
      arguments: call.function.arguments,
    },
  ]);
  // The turn's text sits after the first reasoning and before the first call.
  return [
    ...first.slice(0, -1),
    ...(text.length > 0 ? [{ role: message.role, content: text }] : []),
    ...first.slice(-1),
    ...rest.flat(),
  ];
}

function joinText(content: string | OpenAiContentPart[]): string {
  return typeof content === 'string'
    ? content
    : content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
}

function toContent(content: string | OpenAiContentPart[]): string | OpenAiResponsesContentPart[] {
  return typeof content === 'string' ? content : content.map((part) => toContentPart(part));
}

// The pipeline sends every native file as an `image_url` data URL. Responses
// takes images as `input_image` and anything else (PDF) as `input_file`.
function toContentPart(part: OpenAiContentPart): OpenAiResponsesContentPart {
  if (part.type === 'text') {
    return { type: 'input_text', text: part.text };
  }
  const { url } = part.image_url;
  const match = OPENAI_RESPONSES_DATA_URL_PATTERN.exec(url);
  const mimeType = match?.[1]?.toLowerCase();
  const subtype = match?.[2]?.toLowerCase();
  if (mimeType === undefined || subtype === undefined || mimeType.startsWith('image/')) {
    return { type: 'input_image', image_url: url, detail: 'auto' };
  }
  return {
    type: 'input_file',
    filename: `${OPENAI_RESPONSES_FILE_BASENAME}.${subtype}`,
    file_data: url,
  };
}

// `strict: false` is explicit: left out, Responses tries to force the schema
// into strict mode, which changes which arguments the model must send.
function toFunctionTool(tool: OpenAiToolSpec): OpenAiResponsesFunctionTool {
  return {
    type: 'function',
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
    strict: false,
  };
}

function toTextFormat(format: OpenAiChatResponseFormat): OpenAiResponsesTextFormat {
  return format.type === 'json_schema' ? { type: format.type, ...format.json_schema } : format;
}

// Reasoning items ride on a call's `extra_content.openai.reasoning_items`.
// Only items with `encrypted_content` can be replayed under `store: false`;
// a bare id would be looked up on OpenAI's side and not found.
function readReasoningItems(
  call: OpenAiToolCallPayload,
  seen: Set<string>,
): OpenAiResponsesReasoningItem[] {
  const carried = asRecord(call.extra_content?.['openai'])?.['reasoning_items'];
  const items: OpenAiResponsesReasoningItem[] = [];
  for (const entry of Array.isArray(carried) ? carried : []) {
    const item = toReasoningItem(entry);
    if (item !== undefined && !seen.has(item.id)) {
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

function toReasoningItem(entry: unknown): OpenAiResponsesReasoningItem | undefined {
  const record = asRecord(entry);
  const id = record?.['id'];
  const encrypted = record?.['encrypted_content'];
  if (record?.['type'] !== 'reasoning' || typeof id !== 'string' || typeof encrypted !== 'string') {
    return undefined;
  }
  const summary = record['summary'];
  return {
    type: 'reasoning',
    id,
    summary: Array.isArray(summary) ? summary : [],
    encrypted_content: encrypted,
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value !== 'object' || value === null || Array.isArray(value)
    ? undefined
    : (value as Record<string, unknown>);
}
