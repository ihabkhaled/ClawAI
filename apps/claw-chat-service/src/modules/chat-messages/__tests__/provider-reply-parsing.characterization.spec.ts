/**
 * How each provider's reply becomes an LlmResponse. Written against
 * ChatExecutionManager before the parsers moved out of it, and driven only
 * through members that stayed (the buffered cloud dispatcher and the local
 * Ollama call), so it proves the move changed nothing.
 */
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { LlmResponse } from '../types/execution.types';

vi.mock('../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));

const { httpRequest } = (await vi.importMock('../../../common/utilities')) as { httpRequest: Mock };

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      OLLAMA_SERVICE_URL: 'http://ollama:4008',
      OLLAMA_GENERATE_TIMEOUT_MS: 10_000,
      OLLAMA_KEEP_ALIVE: '5m',
      CHAT_NATIVE_TOOL_CALLING_ENABLED: false,
    }),
  },
}));

type Internals = {
  parseCloudProviderResponse: (
    data: unknown,
    isNativeGemini: boolean,
    provider: string,
    model: string,
    startTime: number,
    usedFallback: boolean,
    promptText: string,
    executionOptions?: Record<string, unknown>,
  ) => LlmResponse;
  callOllama: (
    model: string,
    context: unknown,
    startTime: number,
    usedFallback: boolean,
  ) => Promise<LlmResponse>;
};

const manager = new ChatExecutionManager(
  { buildPromptString: () => 'the prompt' } as never,
  {} as never,
  { setExecutionManager: vi.fn() } as never,
  {} as never,
  {} as never,
  {} as never,
  {} as never,
) as unknown as Internals;

const parse = (
  data: unknown,
  options: { gemini?: boolean; provider?: string; anthropic?: boolean } = {},
): LlmResponse =>
  manager.parseCloudProviderResponse(
    data,
    options.gemini === true,
    options.provider ?? 'OPENAI',
    'model-x',
    Date.now(),
    true,
    'the prompt',
    options.anthropic === true ? { anthropicPromptCache: true } : undefined,
  );

describe('a native Gemini reply', () => {
  it('joins the parts, maps MAX_TOKENS to length and keeps the usage', () => {
    const reply = parse(
      {
        candidates: [
          { content: { parts: [{ text: 'a' }, {}, { text: 'b' }] }, finishReason: 'MAX_TOKENS' },
        ],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 },
      },
      { gemini: true, provider: 'GEMINI' },
    );

    expect(reply).toMatchObject({
      content: 'ab',
      provider: 'GEMINI',
      model: 'model-x',
      inputTokens: 10,
      outputTokens: 2,
      finishReason: 'length',
      usedFallback: true,
      tokenEstimated: false,
    });
  });

  it('lower-cases any other finish reason', () => {
    const reply = parse(
      { candidates: [{ content: { parts: [{ text: 'a' }] }, finishReason: 'STOP' }] },
      { gemini: true, provider: 'GEMINI' },
    );

    expect(reply.finishReason).toBe('stop');
    expect(reply.tokenEstimated).toBe(true);
  });

  it.each([{}, { candidates: [{}] }, { candidates: [{ content: { parts: [{ text: ' ' }] } }] }])(
    'refuses an empty candidate %j',
    (data) => {
      expect(() => parse(data, { gemini: true, provider: 'GEMINI' })).toThrow(
        'Cloud provider GEMINI returned no candidate content',
      );
    },
  );
});

describe('an OpenAI-compatible reply', () => {
  it('reads content, usage and finish reason', () => {
    const reply = parse({
      choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 7, completion_tokens: 1, total_tokens: 8 },
    });

    expect(reply).toMatchObject({
      content: 'hi',
      inputTokens: 7,
      outputTokens: 1,
      finishReason: 'stop',
    });
    expect(reply).not.toHaveProperty('unreportedOutputTokens');
    expect(reply).not.toHaveProperty('toolCalls');
  });

  it('reads non-text content as empty', () => {
    expect(parse({ choices: [{ message: { content: null } }] }).content).toBe('');
  });

  it.each([{ choices: [] }, { choices: [{ finish_reason: 'stop' }] }])(
    'refuses a reply with no message %j',
    (data) => {
      expect(() => parse(data)).toThrow('Cloud provider OPENAI returned no message');
    },
  );
});

describe('an Ollama connector reply', () => {
  it('keeps reasoning out of the answer', () => {
    const reply = parse(
      {
        message: { content: 'answer', thinking: 'hmm' },
        done: true,
        prompt_eval_count: 4,
        eval_count: 5,
      },
      { provider: 'OLLAMA' },
    );

    expect(reply).toMatchObject({
      content: 'answer',
      reasoning: 'hmm',
      finishReason: 'stop',
      inputTokens: 4,
      outputTokens: 5,
    });
  });

  it('leaves the finish reason out of an unfinished reply', () => {
    expect(
      parse({ message: { content: 'a' }, done: false }, { provider: 'OLLAMA' }).finishReason,
    ).toBeUndefined();
  });

  it.each([
    [
      { message: { content: '', thinking: 'only thinking' } },
      'Model model-x reasoned but produced no answer. Retry, or choose a model that returns a direct answer.',
    ],
    [{ message: { content: '' } }, 'Cloud provider OLLAMA returned no message content'],
  ])('refuses an empty reply %j', (data, message) => {
    expect(() => parse(data, { provider: 'OLLAMA' })).toThrow(message);
  });
});

describe('a native Anthropic reply', () => {
  const anthropic = { provider: 'ANTHROPIC', anthropic: true };

  it('reads text, thinking and usage', () => {
    const reply = parse(
      {
        content: [
          { type: 'thinking', thinking: 'plan' },
          { type: 'text', text: 'done' },
        ],
        stop_reason: 'end_turn',
        usage: { input_tokens: 3, output_tokens: 2 },
      },
      anthropic,
    );

    expect(reply).toMatchObject({
      content: 'done',
      reasoning: 'plan',
      inputTokens: 3,
      outputTokens: 2,
    });
  });

  it('refuses a reply with no content', () => {
    expect(() => parse({}, anthropic)).toThrow('Cloud provider ANTHROPIC returned no content');
  });
});

describe('a local Ollama generate reply', () => {
  beforeEach(() => {
    httpRequest.mockReset();
  });

  const call = (data: Record<string, unknown>): Promise<LlmResponse> => {
    httpRequest.mockResolvedValue({ ok: true, status: 200, data });
    return manager.callOllama(
      'llama3',
      { threadMessages: [], fileContents: [] },
      Date.now(),
      false,
    );
  };

  it('keeps the truthful done_reason', async () => {
    await expect(
      call({
        model: 'llama3',
        response: 'ok',
        done: true,
        done_reason: 'length',
        prompt_eval_count: 2,
        eval_count: 3,
      }),
    ).resolves.toMatchObject({
      content: 'ok',
      model: 'llama3',
      inputTokens: 2,
      outputTokens: 3,
      finishReason: 'length',
      usedFallback: false,
    });
  });

  it.each([
    [true, 'stop'],
    [false, 'incomplete'],
  ])('falls back from done=%s to %s', async (done, finishReason) => {
    await expect(call({ model: 'llama3', response: 'ok', done })).resolves.toMatchObject({
      finishReason,
    });
  });

  it('refuses a reply with no visible answer', async () => {
    await expect(
      call({ model: 'llama3', response: '  ', thinking: 'x', done: true }),
    ).rejects.toThrow('Local model returned no visible answer');
  });
});
