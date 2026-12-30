import { beforeEach, describe, expect, it, vi } from 'vitest';

import { httpRequest, httpStream } from '../../../../common/utilities';
import { NativeToolCatalogManager } from '../../managers/native-tool-catalog.manager';
import { ProviderReplyManager } from '../../managers/provider-reply.manager';
import { StreamedReplyShape } from '../../enums/streamed-reply-shape.enum';
import { readOpenAiResponsesReply } from '../openai-responses-reasoning.utility';
import { streamedProviderRequest } from '../streamed-provider-request.utility';

vi.mock('../../../../common/utilities', () => ({ httpRequest: vi.fn(), httpStream: vi.fn() }));

// The money gate of ADR-337: a reply read as a stream must parse to the SAME LlmResponse as the buffered reply.

const replies = new ProviderReplyManager(new NativeToolCatalogManager());
const sink = { text: vi.fn(), toolCall: vi.fn(), shown: vi.fn() };
const request = { url: 'https://api.example.test/v1', body: { model: 'm' }, timeoutMs: 1_000 };

const sse = (...frames: unknown[]): string =>
  frames
    .map((frame) => `data: ${typeof frame === 'string' ? frame : JSON.stringify(frame)}\n\n`)
    .join('');

function streamOf(text: string, size = 7): void {
  vi.mocked(httpStream).mockResolvedValue({
    status: 200,
    ok: true,
    // Cut at arbitrary places, as a network does.
    chunks: (async function* chunks() {
      for (let at = 0; at < text.length; at += size) yield text.slice(at, at + size);
    })(),
  });
}

const run = (shape: StreamedReplyShape) => streamedProviderRequest<never>(request, { shape, sink });

const usage = {
  prompt_tokens: 120,
  completion_tokens: 40,
  total_tokens: 190,
  prompt_tokens_details: { cached_tokens: 64, audio_tokens: 4, cache_write_tokens: 8 },
  completion_tokens_details: { reasoning_tokens: 11 },
};

const chunk = (delta: object, finish: string | null = null) => ({
  id: 'x',
  model: 'gpt-4o',
  choices: [{ index: 0, delta, finish_reason: finish }],
});

const parseChat = (data: never) => ({
  ...replies.parseCloudResponse(data, 'OPENAI', 'gpt-4o', 0, false, 'prompt'),
  latencyMs: 0,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('streamedProviderRequest: Chat Completions', () => {
  it('parses a streamed text reply to the same response as the buffered one', async () => {
    const buffered = {
      id: 'x',
      model: 'gpt-4o',
      choices: [
        { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Hello world' } },
      ],
      usage,
    };
    streamOf(
      sse(
        chunk({ role: 'assistant', reasoning_content: 'hm' }),
        chunk({ content: 'Hello ' }),
        chunk({ content: 'world' }, 'stop'),
        { id: 'x', choices: [], usage },
        '[DONE]',
      ),
    );

    const reply = await run(StreamedReplyShape.OPENAI_CHAT);

    expect(parseChat(reply.data)).toEqual(parseChat(buffered as never));
    expect(sink.text.mock.calls.flat()).toEqual(['Hello ', 'world']);
    expect(vi.mocked(httpStream).mock.calls[0]?.[0]).toMatchObject({
      body: { model: 'm', stream: true, stream_options: { include_usage: true } },
      timeoutMs: 1_000,
      maxTotalMs: 1_000,
    });
  });

  it('rebuilds fragmented and unindexed tool calls, and announces them', async () => {
    const calls = [
      { id: 'a', type: 'function', function: { name: 'f', arguments: '{"p":1}' } },
      {
        id: 'b',
        type: 'function',
        function: { name: 'g', arguments: '{}' },
        extra_content: { google: { thought_signature: 's' } },
      },
    ];
    streamOf(
      sse(
        chunk({
          tool_calls: [{ id: 'a', type: 'function', function: { name: 'f', arguments: '{"p"' } }],
        }),
        chunk({ tool_calls: [{ id: 'a', function: { arguments: ':1}' } }] }),
        chunk({ tool_calls: [calls[1]] }, 'tool_calls'),
        { choices: [], usage },
        '[DONE]',
      ),
    );

    const reply = await run(StreamedReplyShape.OPENAI_CHAT);

    expect(reply.data).toMatchObject({
      choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: calls } }],
    });
    expect(sink.toolCall).toHaveBeenCalled();
    expect(sink.text).not.toHaveBeenCalled();
  });

  it.each([
    ['cut before the finish', sse(chunk({ content: 'Hel' }))],
    ['cut between the finish and the usage', sse(chunk({ content: 'Hel' }, 'stop'))],
  ])('fails, rather than answering short, for a stream %s', async (_name, text) => {
    streamOf(text);

    await expect(run(StreamedReplyShape.OPENAI_CHAT)).rejects.toThrow('ended before');
  });

  it('reads a provider that ignored stream and answered with plain JSON', async () => {
    const body = { choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }], usage };
    streamOf(JSON.stringify(body, null, 2));

    await expect(run(StreamedReplyShape.OPENAI_CHAT)).resolves.toMatchObject({ data: body });
  });

  it('raises an error frame with the status it names, so the retry rules hold', async () => {
    streamOf(sse({ error: { code: 503, message: 'down' } }));

    await expect(run(StreamedReplyShape.OPENAI_CHAT)).rejects.toMatchObject({
      code: expect.any(String),
    });
  });

  it('keeps a refused request as the status and body the buffered call would report', async () => {
    vi.mocked(httpStream).mockResolvedValue({
      status: 429,
      ok: false,
      errorBody: '{"error":{"message":"slow down"}}',
      chunks: (async function* none() {})(),
    });

    await expect(run(StreamedReplyShape.OPENAI_CHAT)).resolves.toEqual({
      status: 429,
      ok: false,
      data: { error: { message: 'slow down' } },
    });
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('sends the call buffered when the provider will not stream this model', async () => {
    vi.mocked(httpStream).mockResolvedValue({
      status: 400,
      ok: false,
      errorBody: '{"error":{"message":"Your organization must be verified to stream"}}',
      chunks: (async function* none() {})(),
    });
    vi.mocked(httpRequest).mockResolvedValue({ status: 200, ok: true, data: { fine: true } });

    await expect(run(StreamedReplyShape.OPENAI_CHAT)).resolves.toMatchObject({
      data: { fine: true },
    });
    expect(vi.mocked(httpRequest).mock.calls[0]?.[0].body).toEqual({ model: 'm' });
  });
});

describe('streamedProviderRequest: Anthropic Messages', () => {
  const start = {
    type: 'message_start',
    message: {
      id: 'msg',
      type: 'message',
      role: 'assistant',
      model: 'claude',
      content: [],
      stop_reason: null,
      usage: {
        input_tokens: 10,
        cache_read_input_tokens: 90,
        cache_creation_input_tokens: 5,
        output_tokens: 1,
      },
    },
  };

  it('parses to the same response as the buffered reply, usage and tool call included', async () => {
    const buffered = {
      ...start.message,
      content: [
        { type: 'thinking', thinking: 'plan', signature: 'sig' },
        { type: 'text', text: 'Reading it.' },
        { type: 'tool_use', id: 't1', name: 'f', input: { path: 'a' } },
      ],
      stop_reason: 'tool_use',
      usage: { ...start.message.usage, output_tokens: 25 },
    };
    const delta = (index: number, value: object) => ({
      type: 'content_block_delta',
      index,
      delta: value,
    });
    const open = (index: number, block: object) => ({
      type: 'content_block_start',
      index,
      content_block: block,
    });
    streamOf(
      sse(
        start,
        open(0, { type: 'thinking', thinking: '', signature: '' }),
        delta(0, { type: 'thinking_delta', thinking: 'plan' }),
        delta(0, { type: 'signature_delta', signature: 'sig' }),
        open(1, { type: 'text', text: '' }),
        delta(1, { type: 'text_delta', text: 'Reading it.' }),
        open(2, { type: 'tool_use', id: 't1', name: 'f', input: {} }),
        delta(2, { type: 'input_json_delta', partial_json: '{"path":' }),
        delta(2, { type: 'input_json_delta', partial_json: '"a"}' }),
        {
          type: 'message_delta',
          delta: { stop_reason: 'tool_use' },
          usage: { output_tokens: 25 },
        },
        { type: 'message_stop' },
      ),
    );

    const reply = await run(StreamedReplyShape.ANTHROPIC);

    const parse = (data: never) => ({
      ...replies.parseAnthropicMessagesResponse(data, 'ANTHROPIC', 'claude', 0, false, 'p'),
      latencyMs: 0,
    });
    expect(reply.data).toEqual(buffered);
    expect(parse(reply.data)).toEqual(parse(buffered as never));
    expect(sink.text.mock.calls.flat()).toEqual(['Reading it.']);
    expect(sink.toolCall).toHaveBeenCalledTimes(1);
  });

  it('keeps the reply when max_tokens cut a tool input in half', async () => {
    streamOf(
      sse(
        start,
        {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: 't1', name: 'f', input: {} },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: '{"path":' },
        },
        {
          type: 'message_delta',
          delta: { stop_reason: 'max_tokens' },
          usage: { output_tokens: 9 },
        },
        { type: 'message_stop' },
      ),
    );

    const reply = await run(StreamedReplyShape.ANTHROPIC);

    // The buffered reader gets the same reply, keeps its usage and reads no call from it.
    expect(
      replies.parseAnthropicMessagesResponse(reply.data, 'ANTHROPIC', 'claude', 0, false, 'p'),
    ).toMatchObject({ toolCallCut: true, outputTokens: 9, finishReason: 'length' });
    expect(reply).toMatchObject({
      data: {
        stop_reason: 'max_tokens',
        usage: { output_tokens: 9 },
        content: [{ type: 'tool_use', id: 't1', input: {} }],
      },
    });
  });

  it('fails a stream with no message_stop', async () => {
    streamOf(sse(start));

    await expect(run(StreamedReplyShape.ANTHROPIC)).rejects.toThrow('ended before');
  });
});

describe('streamedProviderRequest: Responses', () => {
  it('hands the final response object to the same reader as the buffered reply', async () => {
    const response = {
      id: 'r',
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'Done' }] }],
      usage: { input_tokens: 7, output_tokens: 3, total_tokens: 10 },
    };
    streamOf(
      sse(
        { type: 'response.output_text.delta', delta: 'Done' },
        { type: 'response.completed', response },
      ),
    );

    const reply = await run(StreamedReplyShape.OPENAI_RESPONSES);

    expect(readOpenAiResponsesReply(reply.data)).toEqual(readOpenAiResponsesReply(response));
    expect(sink.text).toHaveBeenCalledWith('Done');
  });
});
