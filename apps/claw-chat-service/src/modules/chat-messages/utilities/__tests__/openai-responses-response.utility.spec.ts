import { extractOpenAiCompatibleUsage, unreportedOutputTokens } from '@claw/shared-utilities';

import { BusinessException } from '../../../../common/errors';
import { ProviderToolDialect } from '../../../../common/enums';
import { fromOpenAiResponsesResponse } from '../openai-responses-response.utility';
import { normalizeToolCalls } from '../provider-tool-translation.utility';

const message = (...content: unknown[]): Record<string, unknown> => ({
  type: 'message',
  id: 'msg_1',
  role: 'assistant',
  status: 'completed',
  content,
});

const text = (value: string): Record<string, unknown> => ({
  type: 'output_text',
  text: value,
  annotations: [],
});

const functionCall = (
  callId: string,
  name: string,
  args: string,
  status = 'completed',
): Record<string, unknown> => ({
  type: 'function_call',
  id: `fc_${callId}`,
  call_id: callId,
  name,
  arguments: args,
  status,
});

const reasoning = {
  type: 'reasoning',
  id: 'rs_1',
  summary: [{ type: 'summary_text', text: 'thinking' }],
  encrypted_content: 'opaque',
};

const reply = (
  output: unknown[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  id: 'resp_1',
  object: 'response',
  status: 'completed',
  error: null,
  incomplete_details: null,
  output,
  usage: {
    input_tokens: 100,
    input_tokens_details: { cached_tokens: 40 },
    output_tokens: 50,
    output_tokens_details: { reasoning_tokens: 30 },
    total_tokens: 150,
  },
  ...extra,
});

const incomplete = (reason: string): Record<string, unknown> => ({
  status: 'incomplete',
  incomplete_details: { reason },
});

const thrownBy = (raw: unknown): BusinessException => {
  try {
    fromOpenAiResponsesResponse(raw);
  } catch (error: unknown) {
    if (error instanceof BusinessException) {
      return error;
    }
  }
  throw new Error('expected a BusinessException');
};

describe('fromOpenAiResponsesResponse', () => {
  describe('text', () => {
    it('renders a text reply as one stop choice', () => {
      const result = fromOpenAiResponsesResponse(reply([message(text('Hello'))]));

      expect(result.id).toBe('resp_1');
      expect(result.choices).toEqual([
        { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Hello' } },
      ]);
    });

    it('joins every text part of every message item', () => {
      const result = fromOpenAiResponsesResponse(
        reply([message(text('a'), text('b')), message(text('c'))]),
      );

      expect(result.choices[0]?.message?.content).toBe('abc');
    });

    it('keeps reasoning items out of the answer', () => {
      const result = fromOpenAiResponsesResponse(reply([reasoning, message(text('42'))]));

      expect(result.choices[0]?.message).toEqual({ role: 'assistant', content: '42' });
    });

    it('ignores item and part types it does not know', () => {
      const result = fromOpenAiResponsesResponse(
        reply([{ type: 'web_search_call' }, null, 'junk', message({ type: 'new' }, text('ok'))]),
      );

      expect(result.choices[0]?.message?.content).toBe('ok');
    });
  });

  describe('tool calls', () => {
    it('renders one call with the call_id, not the item id', () => {
      const result = fromOpenAiResponsesResponse(
        reply([functionCall('call_a', 'get_weather', '{"city":"Cairo"}')]),
      );

      expect(result.choices[0]).toEqual({
        index: 0,
        finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'call_a',
              type: 'function',
              function: { name: 'get_weather', arguments: '{"city":"Cairo"}' },
            },
          ],
        },
      });
    });

    it('keeps several calls in order, with text and reasoning items beside them', () => {
      const result = fromOpenAiResponsesResponse(
        reply([
          reasoning,
          message(text('Checking.')),
          functionCall('call_a', 'one', '{}'),
          functionCall('call_b', 'two', '{"n":2}'),
        ]),
      );

      const choice = result.choices[0];
      expect(choice?.finish_reason).toBe('tool_calls');
      expect(choice?.message?.content).toBe('Checking.');
      expect(choice?.message?.tool_calls?.map((call) => call.id)).toEqual(['call_a', 'call_b']);
      expect(choice?.message?.reasoning_items).toEqual([reasoning]);
    });

    it('is read by the existing tool call normalizer', () => {
      const result = fromOpenAiResponsesResponse(
        reply([
          functionCall(
            'call_a',
            'workspace_files',
            '{"operation":"read","targetId":"t1","path":"a.txt"}',
          ),
        ]),
      );
      const lookup = new Map([
        [
          'workspace_files',
          {
            nativeName: 'workspace_files',
            toolName: 'workspace.files',
            toolVersion: '1',
            operations: ['read'],
            targetIds: ['t1'],
          },
        ],
      ]);

      const calls = normalizeToolCalls(
        result.choices[0]?.message?.tool_calls,
        ProviderToolDialect.OPENAI,
        lookup as never,
      );

      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ callId: 'call_a', toolName: 'workspace.files' });
    });

    it('drops a call with no name and defaults missing arguments and call_id', () => {
      const result = fromOpenAiResponsesResponse(
        reply([
          { type: 'function_call', call_id: 'x' },
          { type: 'function_call', name: 'ping' },
        ]),
      );

      expect(result.choices[0]?.message?.tool_calls).toEqual([
        { type: 'function', function: { name: 'ping', arguments: '{}' } },
      ]);
    });
  });

  describe('incomplete', () => {
    it('reports max_output_tokens as length and keeps the partial text', () => {
      const result = fromOpenAiResponsesResponse(
        reply([message(text('Half a sen'))], incomplete('max_output_tokens')),
      );

      expect(result.choices[0]?.finish_reason).toBe('length');
      expect(result.choices[0]?.message?.content).toBe('Half a sen');
    });

    it('reports a budget spent entirely on reasoning as an empty length reply', () => {
      const result = fromOpenAiResponsesResponse(
        reply([reasoning], incomplete('max_output_tokens')),
      );

      expect(result.choices[0]).toEqual({
        index: 0,
        finish_reason: 'length',
        message: { role: 'assistant', content: '' },
      });
      expect(result.usage?.completion_tokens).toBe(50);
    });

    it('keeps complete calls and drops the cut-off one', () => {
      const result = fromOpenAiResponsesResponse(
        reply(
          [
            functionCall('call_a', 'one', '{"n":1}'),
            functionCall('call_b', 'two', '{"n":', 'incomplete'),
          ],
          incomplete('max_output_tokens'),
        ),
      );

      expect(result.choices[0]?.finish_reason).toBe('length');
      expect(result.choices[0]?.message?.tool_calls?.map((call) => call.id)).toEqual(['call_a']);
    });

    it('gives a blocked reply with no text no message, as the parser expects', () => {
      const result = fromOpenAiResponsesResponse(
        reply([functionCall('call_a', 'one', '{}')], incomplete('content_filter')),
      );

      expect(result.choices).toEqual([{ index: 0, finish_reason: 'content_filter' }]);
    });

    it('keeps the text that came through before a content filter', () => {
      const result = fromOpenAiResponsesResponse(
        reply([message(text('Start'))], incomplete('content_filter')),
      );

      expect(result.choices[0]?.finish_reason).toBe('content_filter');
      expect(result.choices[0]?.message?.content).toBe('Start');
    });
  });

  describe('refusal', () => {
    it('shows the refusal as the answer', () => {
      const result = fromOpenAiResponsesResponse(
        reply([message({ type: 'refusal', refusal: 'I cannot help with that.' })]),
      );

      expect(result.choices[0]?.finish_reason).toBe('stop');
      expect(result.choices[0]?.message).toEqual({
        role: 'assistant',
        content: 'I cannot help with that.',
        refusal: 'I cannot help with that.',
      });
    });
  });

  describe('failures', () => {
    it('throws the provider sentence for a failed response', () => {
      const error = thrownBy(
        reply([], {
          status: 'failed',
          error: { code: 'server_error', message: 'The model failed to generate a response.' },
        }),
      );

      expect(error.message).toBe('The model failed to generate a response.');
      expect(error).toMatchObject({ upstreamStatus: 502 });
    });

    it('classifies a rate limit like an HTTP 429', () => {
      const error = thrownBy(
        reply([], { status: 'failed', error: { code: 'rate_limit_exceeded', message: 'Slow.' } }),
      );

      expect(error.constructor.name).toBe('ProviderRateLimitedException');
    });

    it('never passes on provider text that carries a URL', () => {
      const error = thrownBy({
        error: { code: 'invalid_prompt', message: 'See https://example.com/key/abc' },
      });

      expect(error.message).toBe('Provider OPENAI could not generate a response');
      expect(error).toMatchObject({ upstreamStatus: 400 });
    });

    it.each(['failed', 'cancelled', 'queued', 'in_progress'])(
      'throws for status %s with no error object',
      (status) => {
        expect(thrownBy({ id: 'resp_1', status, output: [] }).message).toBe(
          'Provider OPENAI could not generate a response',
        );
      },
    );
  });

  describe('usage', () => {
    it('maps the counts so the existing extractor reads all of them', () => {
      const result = fromOpenAiResponsesResponse(reply([message(text('x'))]));

      expect(result.usage).toEqual({
        prompt_tokens: 100,
        completion_tokens: 50,
        total_tokens: 150,
        prompt_tokens_details: { cached_tokens: 40 },
        completion_tokens_details: { reasoning_tokens: 30 },
      });
      expect(extractOpenAiCompatibleUsage(result)).toMatchObject({
        promptTokens: 100,
        completionTokens: 50,
        cachedPromptTokens: 40,
        reasoningTokens: 30,
      });
      expect(unreportedOutputTokens(result)).toBe(0);
    });

    it('computes a missing total and leaves absent details absent', () => {
      const result = fromOpenAiResponsesResponse(
        reply([], { usage: { input_tokens: 3, output_tokens: 4 } }),
      );

      expect(result.usage).toEqual({ prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 });
    });

    it.each([null, undefined, {}, { input_tokens: 3 }])(
      'omits usage it cannot read (%j) instead of billing zero',
      (usage) => {
        expect(fromOpenAiResponsesResponse(reply([], { usage })).usage).toBeUndefined();
      },
    );
  });

  describe('missing fields', () => {
    it.each([undefined, null, 'text', [], {}, { id: 'resp_1', status: 'completed' }])(
      'returns no choice for %j',
      (raw) => {
        expect(fromOpenAiResponsesResponse(raw).choices).toEqual([]);
      },
    );

    it('copes with no id, no status and an empty message', () => {
      const result = fromOpenAiResponsesResponse({ output: [{ type: 'message' }] });

      expect(result).toEqual({
        id: '',
        choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: '' } }],
      });
    });
  });
});
