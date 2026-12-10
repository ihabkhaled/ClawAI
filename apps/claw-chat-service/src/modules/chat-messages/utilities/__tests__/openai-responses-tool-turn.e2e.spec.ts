/**
 * A whole tool turn on `/v1/responses`, through the three translators and the real code on both
 * sides of them: the catalog and tool-turn builders that make the Chat Completions body, and the
 * parsers that read the answer (tool-call normalizer, usage extractor, SSE reader). OpenAI is
 * `FakeOpenAiResponsesApi`, which refuses a wrong request shape.
 */
import { extractOpenAiCompatibleUsage } from '@claw/shared-utilities';
import { describe, expect, it } from 'vitest';

import { AiStreamProtocol, ProviderToolDialect } from '../../../../common/enums';
import type { ToolDefinitionDto } from '../../dto/runtime-v2.dto';
import type { OpenAiChatMessage, OpenAiChatRequest } from '../../types/execution.types';
import type { OpenAiResponsesTranslatedResponse } from '../../types/openai-responses-response.types';
import type { NormalizedStreamFragment } from '../../types/provider-stream.types';
import type { OpenAiToolCallPayload } from '../../types/provider-tool.types';
import { toOpenAiResponsesRequest } from '../openai-responses-request.utility';
import { fromOpenAiResponsesResponse } from '../openai-responses-response.utility';
import {
  createReasoningAwareResponsesTranslator,
  readOpenAiResponsesReply,
} from '../openai-responses-reasoning.utility';
import { needsOpenAiResponsesApi } from '../openai-responses-route.utility';
import { ProviderStreamReader } from '../provider-stream-reader.utility';
import {
  buildOpenAiToolTurnMessages,
  normalizeToolCalls,
  toOpenAiToolSpecs,
  toToolTurnCall,
  translateToolCatalog,
} from '../provider-tool-translation.utility';
import { FAKE_USAGE, FakeOpenAiResponsesApi, type FakeReply } from './openai-responses-api.fake';

const MODEL = 'gpt-6-astra';

// `required: []` is what Runtime V2 emits; strict mode would refuse it.
const DEFINITION = {
  name: 'workspace.files',
  version: '1.0.0',
  description: 'Reads files in the workspace.',
  operations: ['read', 'list'],
  targetIds: ['workspace'],
  inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: [] },
} as unknown as ToolDefinitionDto;

const CATALOG = translateToolCatalog([DEFINITION], ProviderToolDialect.OPENAI);
const READ_A = '{"operation":"read","targetId":"workspace","arguments":{"path":"a.txt"}}';
const READ_B = '{"operation":"read","targetId":"workspace","arguments":{"path":"b.txt"}}';

const HISTORY: OpenAiChatMessage[] = [
  { role: 'system', content: 'You are ClawAI.' },
  { role: 'user', content: 'Hi' },
  { role: 'assistant', content: 'Hello. What do you need?' },
  {
    role: 'user',
    content: [
      { type: 'text', text: 'Read a.txt and compare it with this screenshot.' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' } },
    ],
  },
];

function chatBody(stream: boolean, extra: readonly OpenAiChatMessage[] = []): OpenAiChatRequest {
  return {
    model: MODEL,
    messages: [...HISTORY, ...extra],
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    tools: toOpenAiToolSpecs(CATALOG.specs),
    tool_choice: 'auto',
    max_completion_tokens: 4096,
    reasoning_effort: 'low',
  };
}

function json(reply: FakeReply): Record<string, unknown> {
  // A refusal prints OpenAI's message, which names the bad field.
  expect(reply.status === 200 ? undefined : reply.json).toBeUndefined();
  return reply.json as Record<string, unknown>;
}

function sse(reply: FakeReply): string {
  expect(reply.status === 200 ? undefined : reply.json).toBeUndefined();
  expect(reply.sse).toBeDefined();
  return reply.sse ?? '';
}

/** The raw Responses SSE, cut mid-line like a network does, into the reader as it is wired. */
function readStream(wire: string): NormalizedStreamFragment[] {
  const reader = new ProviderStreamReader(
    AiStreamProtocol.OPENAI_SSE,
    createReasoningAwareResponsesTranslator(),
  );
  const fragments: NormalizedStreamFragment[] = [];
  for (let at = 0; at < wire.length; at += 37) {
    fragments.push(...reader.push(wire.slice(at, at + 37)));
  }
  fragments.push(...reader.flush());
  return fragments;
}

/** A buffered reply as the manager reads it. */
function readReply(reply: FakeReply): OpenAiResponsesTranslatedResponse {
  return readOpenAiResponsesReply(json(reply));
}

function textOf(fragments: NormalizedStreamFragment[]): string {
  return fragments.map((f) => (f.kind === 'content' ? f.text : '')).join('');
}

function streamedCalls(fragments: NormalizedStreamFragment[]): unknown[] {
  return fragments.flatMap((f) => (f.kind === 'tool-calls' ? [...f.calls] : []));
}

function finishReasons(fragments: NormalizedStreamFragment[]): unknown[] {
  return fragments.flatMap((f) => (f.kind === 'done' ? [f.finishReason] : []));
}

/** What the tool loop appends after running the calls. */
function toolTurnMessages(rawCalls: unknown, assistantText: string): readonly OpenAiChatMessage[] {
  const calls = normalizeToolCalls(rawCalls, ProviderToolDialect.OPENAI, CATALOG.lookup);
  return buildOpenAiToolTurnMessages(
    [
      {
        assistantText,
        calls: calls.map(toToolTurnCall),
        results: calls.map((call) => ({
          callId: call.callId,
          content: `contents of ${String(call.arguments['path'])}`,
          isError: false,
        })),
      },
    ],
    'OPENAI',
    true,
  );
}

function inputOf(request: Record<string, unknown> | undefined): Array<Record<string, unknown>> {
  return (request?.['input'] ?? []) as Array<Record<string, unknown>>;
}

function twoCallsThenAnswer(): FakeOpenAiResponsesApi {
  return new FakeOpenAiResponsesApi([
    {
      kind: 'tools',
      preamble: 'Reading both.',
      calls: [
        { name: 'workspace_files', arguments: READ_A },
        { name: 'workspace_files', arguments: READ_B },
      ],
    },
    { kind: 'text', text: 'The files match the screenshot.' },
  ]);
}

describe('the fake refuses what OpenAI refuses', () => {
  it.each([
    ['an untranslated Chat Completions body', chatBody(false), 'messages'],
    [
      'a nested Chat Completions tool',
      { model: MODEL, input: 'x', tools: toOpenAiToolSpecs(CATALOG.specs) },
      'tools[0].name',
    ],
    [
      'a tool role item',
      { model: MODEL, input: [{ role: 'tool', content: 'x' }] },
      'input[0].role',
    ],
    [
      'input_text under the assistant role',
      {
        model: MODEL,
        input: [{ role: 'assistant', content: [{ type: 'input_text', text: 'x' }] }],
      },
      'input[0].content[0].type',
    ],
    [
      'an output with no call',
      { model: MODEL, input: [{ type: 'function_call_output', call_id: 'c', output: 'x' }] },
      'input',
    ],
    [
      'a call with no output',
      {
        model: MODEL,
        input: [{ type: 'function_call', call_id: 'c', name: 'f', arguments: '{}' }],
      },
      'input',
    ],
    [
      'include_usage',
      { model: MODEL, input: 'x', stream: true, stream_options: { include_usage: true } },
      'stream_options.include_usage',
    ],
    [
      'strict mode on an optional property',
      {
        model: MODEL,
        input: 'x',
        tools: [{ type: 'function', name: 'f', parameters: DEFINITION.inputSchema, strict: true }],
      },
      'tools',
    ],
  ])('%s', (_label, body, param) => {
    const reply = new FakeOpenAiResponsesApi([]).create(body);

    expect(reply.status).toBe(400);
    expect(reply.json).toMatchObject({ error: { param } });
  });
});

describe('a tool turn, buffered', () => {
  it('goes request, two calls, results, final answer, with usage on both calls', () => {
    const api = twoCallsThenAnswer();

    const first = readReply(api.create(toOpenAiResponsesRequest(chatBody(false))));
    const message = first.choices[0]?.message;

    expect(first.choices[0]?.finish_reason).toBe('tool_calls');
    expect(message?.content).toBe('Reading both.');
    expect(message?.tool_calls?.map((c: OpenAiToolCallPayload) => c.id)).toEqual([
      'call_1_0',
      'call_1_1',
    ]);
    expect(extractOpenAiCompatibleUsage(first)).toMatchObject({
      promptTokens: FAKE_USAGE.input_tokens,
      completionTokens: FAKE_USAGE.output_tokens,
      cachedPromptTokens: 1024,
      reasoningTokens: 64,
    });

    const followUp = chatBody(false, toolTurnMessages(message?.tool_calls, 'Reading both.'));
    const final = readReply(api.create(toOpenAiResponsesRequest(followUp)));

    expect(final.choices[0]?.finish_reason).toBe('stop');
    expect(final.choices[0]?.message?.content).toBe('The files match the screenshot.');
    expect(final.choices[0]?.message?.tool_calls).toBeUndefined();
    expect(final.usage?.total_tokens).toBe(FAKE_USAGE.total_tokens);
    expect(inputOf(api.requests[1]).filter((i) => i['type'] === 'function_call_output')).toEqual([
      { type: 'function_call_output', call_id: 'call_1_0', output: 'contents of a.txt' },
      { type: 'function_call_output', call_id: 'call_1_1', output: 'contents of b.txt' },
    ]);
  });

  it('keeps nothing on OpenAI, caps output and does not force strict schemas', () => {
    const api = new FakeOpenAiResponsesApi([{ kind: 'text', text: 'ok' }]);

    json(api.create(toOpenAiResponsesRequest(chatBody(false))));

    expect(api.requests[0]).toMatchObject({
      store: false,
      max_output_tokens: 4096,
      reasoning: { effort: 'low' },
      tool_choice: 'auto',
      tools: [{ type: 'function', name: 'workspace_files', strict: false }],
    });
  });

  it('accepts the follow-up that no longer offers tools', () => {
    const api = twoCallsThenAnswer();
    const first = readReply(api.create(toOpenAiResponsesRequest(chatBody(false))));
    const { tools, tool_choice, ...followUp } = chatBody(
      false,
      toolTurnMessages(first.choices[0]?.message?.tool_calls, 'Reading both.'),
    );

    expect(needsOpenAiResponsesApi('OPENAI', MODEL, followUp)).toBe(true);
    const final = readReply(api.create(toOpenAiResponsesRequest(followUp)));

    expect(final.choices[0]?.message?.content).toBe('The files match the screenshot.');
    expect(api.requests[1]).not.toHaveProperty('tools');
  });

  it('reports a cut-off reply as length', () => {
    const api = new FakeOpenAiResponsesApi([{ kind: 'incomplete', text: 'half an ans' }]);

    const reply = readReply(api.create(toOpenAiResponsesRequest(chatBody(false))));

    expect(reply.choices[0]?.finish_reason).toBe('length');
    expect(reply.choices[0]?.message?.content).toBe('half an ans');
  });

  it('throws on a failed response instead of answering empty', () => {
    const api = new FakeOpenAiResponsesApi([
      { kind: 'failed', code: 'server_error', message: 'The model failed.' },
    ]);
    const raw = json(api.create(toOpenAiResponsesRequest(chatBody(false))));

    expect(() => fromOpenAiResponsesResponse(raw)).toThrow('The model failed.');
  });
});

describe('a tool turn, streaming', () => {
  it('goes request, two calls, results, final answer, with usage on both calls', () => {
    const api = twoCallsThenAnswer();

    const first = readStream(sse(api.create(toOpenAiResponsesRequest(chatBody(true)))));
    const calls = streamedCalls(first);

    expect(textOf(first)).toBe('Reading both.');
    expect(finishReasons(first)).toEqual(['tool_calls']);
    expect(calls).toEqual([
      expect.objectContaining({
        id: 'call_1_0',
        function: { name: 'workspace_files', arguments: READ_A },
      }),
      expect.objectContaining({
        id: 'call_1_1',
        function: { name: 'workspace_files', arguments: READ_B },
      }),
    ]);
    expect(first.filter((f) => f.kind === 'usage')).toEqual([
      expect.objectContaining({
        promptTokens: FAKE_USAGE.input_tokens,
        completionTokens: FAKE_USAGE.output_tokens,
        totalTokens: FAKE_USAGE.total_tokens,
        cachedPromptTokens: 1024,
        reasoningTokens: 64,
      }),
    ]);

    const followUp = chatBody(true, toolTurnMessages(calls, textOf(first)));
    const final = readStream(sse(api.create(toOpenAiResponsesRequest(followUp))));

    expect(textOf(final)).toBe('The files match the screenshot.');
    expect(finishReasons(final)).toEqual(['stop']);
    expect(streamedCalls(final)).toEqual([]);
    expect(final.filter((f) => f.kind === 'usage')).toHaveLength(1);
  });

  it('reports a cut-off stream as length, with its usage', () => {
    const api = new FakeOpenAiResponsesApi([{ kind: 'incomplete', text: 'half an ans' }]);

    const fragments = readStream(sse(api.create(toOpenAiResponsesRequest(chatBody(true)))));

    expect(textOf(fragments)).toBe('half an ans');
    expect(finishReasons(fragments)).toEqual(['length']);
    expect(fragments.some((f) => f.kind === 'usage')).toBe(true);
  });

  it.each(['failed', 'stream-error'] as const)('throws on %s', (kind) => {
    const api = new FakeOpenAiResponsesApi([
      { kind, code: 'server_error', message: 'The model failed.' },
    ]);
    const wire = sse(api.create(toOpenAiResponsesRequest(chatBody(true))));

    expect(() => readStream(wire)).toThrow('The model failed.');
  });
});

// OpenAI: "pass back the reasoning items returned with the function calls along with the tool
// outputs" (reasoning guide). With `store: false` they exist only if we send them.
describe('reasoning items come back with the tool results', () => {
  function expectReasoningBeforeCalls(input: Array<Record<string, unknown>>): void {
    const reasoning = input.findIndex((item) => item['type'] === 'reasoning');
    expect(input[reasoning]).toMatchObject({ id: 'rs_1', encrypted_content: 'gAAAA-1' });
    expect(reasoning).toBeLessThan(input.findIndex((item) => item['type'] === 'function_call'));
    expect(input.filter((item) => item['type'] === 'reasoning')).toHaveLength(1);
  }

  it('buffered', () => {
    const api = twoCallsThenAnswer();
    const first = readReply(api.create(toOpenAiResponsesRequest(chatBody(false))));
    const followUp = chatBody(
      false,
      toolTurnMessages(first.choices[0]?.message?.tool_calls, 'Reading both.'),
    );

    json(api.create(toOpenAiResponsesRequest(followUp)));

    expectReasoningBeforeCalls(inputOf(api.requests[1]));
  });

  it('streaming', () => {
    const api = twoCallsThenAnswer();
    const first = readStream(sse(api.create(toOpenAiResponsesRequest(chatBody(true)))));
    const followUp = chatBody(true, toolTurnMessages(streamedCalls(first), textOf(first)));

    sse(api.create(toOpenAiResponsesRequest(followUp)));

    expectReasoningBeforeCalls(inputOf(api.requests[1]));
  });
});
