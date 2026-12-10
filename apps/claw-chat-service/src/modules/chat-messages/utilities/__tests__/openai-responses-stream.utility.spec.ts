import { AiReasoningVisibility, AiStreamProtocol } from '../../../../common/enums';
import {
  BusinessException,
  ProviderCreditExhaustedException,
  ProviderRateLimitedException,
} from '../../../../common/errors';
import type { NormalizedStreamFragment } from '../../types/provider-stream.types';
import { createOpenAiResponsesStreamTranslator } from '../openai-responses-stream.utility';
import { ProviderStreamReader } from '../provider-stream-reader.utility';

const USAGE = {
  input_tokens: 120,
  input_tokens_details: { cached_tokens: 100 },
  output_tokens: 40,
  output_tokens_details: { reasoning_tokens: 25 },
  total_tokens: 160,
};

const textDelta = (delta: string): unknown => ({
  type: 'response.output_text.delta',
  output_index: 0,
  content_index: 0,
  item_id: 'msg_1',
  delta,
});

const callAdded = (outputIndex: number, callId: string, name: string): unknown => ({
  type: 'response.output_item.added',
  output_index: outputIndex,
  item: { type: 'function_call', id: `fc_${callId}`, call_id: callId, name, arguments: '' },
});

const argsDelta = (outputIndex: number, delta: string): unknown => ({
  type: 'response.function_call_arguments.delta',
  output_index: outputIndex,
  delta,
});

const argsDone = (outputIndex: number, args: string): unknown => ({
  type: 'response.function_call_arguments.done',
  output_index: outputIndex,
  arguments: args,
});

const callDone = (outputIndex: number, callId: string, name: string, args: string): unknown => ({
  type: 'response.output_item.done',
  output_index: outputIndex,
  item: { type: 'function_call', call_id: callId, name, arguments: args },
});

const completed = { type: 'response.completed', response: { status: 'completed', usage: USAGE } };

/** Runs events through the translator AND the real parser that reads its output. */
function read(events: unknown[]): NormalizedStreamFragment[] {
  const translate = createOpenAiResponsesStreamTranslator();
  const reader = new ProviderStreamReader(AiStreamProtocol.OPENAI_SSE);
  const fragments = events
    .flatMap((event) => translate(event))
    .flatMap((chunk) => reader.push(`data: ${JSON.stringify(chunk)}\n\n`));
  return [...fragments, ...reader.flush()];
}

function failureOf(event: unknown): unknown {
  try {
    createOpenAiResponsesStreamTranslator()(event);
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected the translator to throw');
}

describe('createOpenAiResponsesStreamTranslator', () => {
  it('turns text deltas into content, then finishes with stop and usage', () => {
    expect(read([textDelta('Hel'), textDelta('lo'), completed])).toEqual([
      { kind: 'content', text: 'Hel' },
      { kind: 'content', text: 'lo' },
      { kind: 'done', finishReason: 'stop' },
      {
        kind: 'usage',
        promptTokens: 120,
        completionTokens: 40,
        totalTokens: 160,
        cachedPromptTokens: 100,
        reasoningTokens: 25,
      },
    ]);
  });

  it('keeps interleaved tool calls apart, indexed from zero past other output items', () => {
    const fragments = read([
      { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning' } },
      callAdded(1, 'call_a', 'weather'),
      callAdded(2, 'call_b', 'clock'),
      argsDelta(1, '{"city":'),
      argsDelta(2, '{"tz":'),
      argsDelta(1, '"Cairo"}'),
      argsDelta(2, '"UTC"}'),
      argsDone(1, '{"city":"Cairo"}'),
      argsDone(2, '{"tz":"UTC"}'),
      callDone(1, 'call_a', 'weather', '{"city":"Cairo"}'),
      callDone(2, 'call_b', 'clock', '{"tz":"UTC"}'),
      completed,
    ]);

    expect(fragments[0]).toEqual({
      kind: 'tool-calls',
      calls: [
        {
          id: 'call_a',
          type: 'function',
          function: { name: 'weather', arguments: '{"city":"Cairo"}' },
        },
        { id: 'call_b', type: 'function', function: { name: 'clock', arguments: '{"tz":"UTC"}' } },
      ],
    });
    expect(fragments[1]).toEqual({ kind: 'done', finishReason: 'tool_calls' });
    expect(fragments[2]).toMatchObject({ kind: 'usage', totalTokens: 160 });
    expect(fragments).toHaveLength(3);
  });

  it.each([
    ['only the arguments.done event', [callAdded(0, 'c', 'f'), argsDone(0, '{"a":1}')]],
    ['only the output_item.done event', [callAdded(0, 'c', 'f'), callDone(0, 'c', 'f', '{"a":1}')]],
    [
      'a done event after partial deltas',
      [callAdded(0, 'c', 'f'), argsDelta(0, '{"a"'), argsDone(0, '{"a":1}')],
    ],
    ['no added event at all', [callDone(0, 'c', 'f', '{"a":1}')]],
  ])('delivers the whole arguments exactly once with %s', (_name, events) => {
    expect(read([...events, completed])[0]).toEqual({
      kind: 'tool-calls',
      calls: [{ id: 'c', type: 'function', function: { name: 'f', arguments: '{"a":1}' } }],
    });
  });

  it.each([
    ['max_output_tokens', 'length'],
    ['content_filter', 'content_filter'],
    ['max_messages', 'length'],
  ])('maps an incomplete response (%s) to finish_reason %s with usage', (reason, finishReason) => {
    const fragments = read([
      textDelta('part'),
      {
        type: 'response.incomplete',
        response: { status: 'incomplete', incomplete_details: { reason }, usage: USAGE },
      },
    ]);

    expect(fragments[1]).toEqual({ kind: 'done', finishReason });
    expect(fragments[2]).toMatchObject({ kind: 'usage', completionTokens: 40 });
  });

  it('reports length, not tool_calls, when a tool call was cut off', () => {
    const fragments = read([
      callAdded(0, 'c', 'f'),
      argsDelta(0, '{"a'),
      {
        type: 'response.incomplete',
        response: { incomplete_details: { reason: 'max_output_tokens' } },
      },
    ]);

    expect(fragments[1]).toEqual({ kind: 'done', finishReason: 'length' });
  });

  it('sends no usage chunk when the provider reported none, and invents no zeros', () => {
    expect(read([{ type: 'response.completed', response: {} }])).toEqual([
      { kind: 'done', finishReason: 'stop' },
    ]);
    const translate = createOpenAiResponsesStreamTranslator();
    const chunks = translate({
      type: 'response.completed',
      response: { usage: { input_tokens: 5, output_tokens: 2, total_tokens: 7 } },
    });
    expect(chunks[1]?.usage).toEqual({ prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 });
  });

  it('shows a refusal as content', () => {
    expect(read([{ type: 'response.refusal.delta', delta: 'No.' }, completed])[0]).toEqual({
      kind: 'content',
      text: 'No.',
    });
  });

  it.each(['response.reasoning_summary_text.delta', 'response.reasoning_text.delta'])(
    'puts %s on the reasoning channel',
    (type) => {
      expect(read([{ type, delta: 'thinking' }])[0]).toEqual({
        kind: 'reasoning',
        text: 'thinking',
        visibility: AiReasoningVisibility.PROVIDER_EXPOSED,
      });
    },
  );

  it('throws on response.failed with the provider sentence', () => {
    const error = failureOf({
      type: 'response.failed',
      response: { status: 'failed', error: { code: 'server_error', message: 'Model crashed' } },
    });

    expect(error).toBeInstanceOf(BusinessException);
    expect(error).toMatchObject({ message: 'Model crashed', upstreamStatus: 502 });
  });

  it('throws on response.failed that carries no error object', () => {
    expect(failureOf({ type: 'response.failed', response: {} })).toBeInstanceOf(BusinessException);
  });

  it('throws on the error event, flat or nested', () => {
    expect(
      failureOf({ type: 'error', code: 'invalid_prompt', message: 'Bad prompt', param: null }),
    ).toMatchObject({ message: 'Bad prompt', upstreamStatus: 400 });
    expect(
      failureOf({ type: 'error', error: { code: 'server_error', message: 'Overloaded' } }),
    ).toMatchObject({ message: 'Overloaded' });
  });

  it('classifies a rate limit and an exhausted account like an HTTP failure', () => {
    expect(
      failureOf({ type: 'error', code: 'rate_limit_exceeded', message: 'Rate limit reached' }),
    ).toBeInstanceOf(ProviderRateLimitedException);
    expect(
      failureOf({
        type: 'error',
        code: 'insufficient_quota',
        message: 'You exceeded your current quota, please check your plan and billing details.',
      }),
    ).toBeInstanceOf(ProviderCreditExhaustedException);
  });

  it('never repeats a provider URL to the user', () => {
    const error = failureOf({
      type: 'error',
      code: 'server_error',
      message: 'See https://example.com/keys/abc',
    });

    expect((error as Error).message).not.toContain('https://');
  });

  it('ignores unknown events, non-function items and junk', () => {
    const translate = createOpenAiResponsesStreamTranslator();
    const ignored: unknown[] = [
      { type: 'response.created', response: {} },
      { type: 'response.in_progress', response: {} },
      { type: 'response.content_part.added', part: {} },
      { type: 'response.output_text.done', text: 'Hello' },
      { type: 'response.something.new', delta: 'x' },
      { type: 'response.output_item.added', output_index: 0, item: { type: 'message' } },
      { type: 'response.output_text.delta', delta: '' },
      argsDelta(9, '{}'),
      argsDone(9, '{}'),
      null,
      'text',
      [],
      {},
    ];

    expect(ignored.flatMap((event) => translate(event))).toEqual([]);
  });

  it('emits nothing after the terminal event', () => {
    const translate = createOpenAiResponsesStreamTranslator();
    translate(completed);

    expect(translate(textDelta('late'))).toEqual([]);
    expect(translate(completed)).toEqual([]);
  });

  it('keeps no state between streams', () => {
    createOpenAiResponsesStreamTranslator()(callAdded(0, 'c', 'f'));

    expect(createOpenAiResponsesStreamTranslator()(completed)[0]?.choices[0]?.finish_reason).toBe(
      'stop',
    );
  });
});
