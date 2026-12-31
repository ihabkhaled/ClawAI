import { TokenEstimatorKind, TokenUsageSource } from '@claw/shared-types';

import { extractOpenAiCompatibleUsage } from '../extract-openai-usage.utility';

describe('extractOpenAiCompatibleUsage', () => {
  it('reads native usage from an OpenAI-compatible response', () => {
    const usage = extractOpenAiCompatibleUsage({
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
    });
    expect(usage).toEqual({
      promptTokens: 100,
      completionTokens: 50,
      totalTokens: 150,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
      estimated: false,
      source: TokenUsageSource.NATIVE,
      estimator: TokenEstimatorKind.NONE,
    });
  });

  it('estimates from text when usage block is missing', () => {
    const usage = extractOpenAiCompatibleUsage(
      { choices: [{ message: { content: 'hi' } }] },
      { promptText: 'hello world', completionText: 'hi there' },
    );
    expect(usage.estimated).toBe(true);
    expect(usage.source).toBe(TokenUsageSource.ESTIMATED);
    expect(usage.estimator).toBe(TokenEstimatorKind.CHAR_DIV_4);
    expect(usage.promptTokens).toBe(3);
    expect(usage.completionTokens).toBe(2);
  });

  it('handles empty text fallbacks as zero estimates', () => {
    const usage = extractOpenAiCompatibleUsage({}, { promptText: '', completionText: '' });
    expect(usage.promptTokens).toBe(0);
    expect(usage.completionTokens).toBe(0);
    expect(usage.totalTokens).toBe(0);
    expect(usage.source).toBe(TokenUsageSource.ESTIMATED);
  });

  it('estimates Arabic completion text', () => {
    const arabic = 'مرحبا بك في كلاو';
    const usage = extractOpenAiCompatibleUsage({}, { completionText: arabic });
    expect(usage.completionTokens).toBe(Math.ceil(arabic.length / 4));
    expect(usage.estimated).toBe(true);
  });

  it('estimates a code-block completion', () => {
    const code = '```ts\nconst x: number = 1;\nconsole.log(x);\n```';
    const usage = extractOpenAiCompatibleUsage({}, { completionText: code });
    expect(usage.completionTokens).toBe(Math.ceil(code.length / 4));
    expect(usage.estimated).toBe(true);
  });

  it('estimates very long text', () => {
    const long = 'token '.repeat(5000); // length 30000
    const usage = extractOpenAiCompatibleUsage({}, { promptText: long });
    expect(usage.promptTokens).toBe(Math.ceil(long.length / 4));
  });

  it('does not throw and estimates for an undefined response', () => {
    expect(() => extractOpenAiCompatibleUsage(undefined)).not.toThrow();
    const usage = extractOpenAiCompatibleUsage(undefined, { promptText: 'abcd' });
    expect(usage.promptTokens).toBe(1);
    expect(usage.source).toBe(TokenUsageSource.ESTIMATED);
  });

  it('reads the audio share of the prompt and of its cached part', () => {
    const usage = extractOpenAiCompatibleUsage({
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 10,
        prompt_tokens_details: {
          cached_tokens: 300,
          audio_tokens: 600,
          cached_tokens_details: { audio_tokens: 200 },
        },
      },
    });

    expect(usage.audioPromptTokens).toBe(600);
    expect(usage.cachedAudioPromptTokens).toBe(200);
  });

  it('never lets an audio count exceed the prompt or the cached part', () => {
    const usage = extractOpenAiCompatibleUsage({
      usage: {
        prompt_tokens: 100,
        completion_tokens: 1,
        prompt_tokens_details: {
          cached_tokens: 20,
          audio_tokens: 500,
          cached_tokens_details: { audio_tokens: 90 },
        },
      },
    });

    expect(usage.audioPromptTokens).toBe(100);
    expect(usage.cachedAudioPromptTokens).toBe(20);
  });

  it('carries no audio field for a reply without audio', () => {
    const usage = extractOpenAiCompatibleUsage({
      usage: { prompt_tokens: 5, completion_tokens: 1 },
    });

    expect(usage).not.toHaveProperty('audioPromptTokens');
    expect(usage).not.toHaveProperty('cachedAudioPromptTokens');
  });

  it('does not throw for malformed (non-object / array / string) responses', () => {
    expect(() => extractOpenAiCompatibleUsage('garbage')).not.toThrow();
    expect(() => extractOpenAiCompatibleUsage(42)).not.toThrow();
    expect(() => extractOpenAiCompatibleUsage([1, 2, 3])).not.toThrow();
    expect(() => extractOpenAiCompatibleUsage({ usage: 'not-an-object' })).not.toThrow();
    const usage = extractOpenAiCompatibleUsage({ usage: null });
    expect(usage.source).toBe(TokenUsageSource.ESTIMATED);
    expect(usage.totalTokens).toBe(0);
  });
});

describe('extractOpenAiCompatibleUsage cache writes', () => {
  it('reports cache_write_tokens as cacheCreationPromptTokens', () => {
    const usage = extractOpenAiCompatibleUsage({
      usage: {
        prompt_tokens: 1000,
        completion_tokens: 10,
        prompt_tokens_details: { cached_tokens: 300, cache_write_tokens: 500 },
      },
    });
    expect(usage.cacheCreationPromptTokens).toBe(500);
    expect(usage.cachedPromptTokens).toBe(300);
    expect(usage.promptTokens).toBe(1000);
  });

  it('leaves it absent when the provider reports none', () => {
    const usage = extractOpenAiCompatibleUsage({
      usage: { prompt_tokens: 1000, completion_tokens: 10 },
    });
    expect(usage).not.toHaveProperty('cacheCreationPromptTokens');
  });
});

describe('extractOpenAiCompatibleUsage stated reasoning', () => {
  it.each([
    ['nested', { completion_tokens_details: { reasoning_tokens: 30 } }, 30],
    ['flat', { reasoning_tokens: 30 }, 30],
    [
      'nested before flat',
      { completion_tokens_details: { reasoning_tokens: 0 }, reasoning_tokens: 30 },
      0,
    ],
    ['cut to the completion', { reasoning_tokens: 95_305 }, 50],
  ])('reads it %s', (_label, reasoning, expected) => {
    const usage = extractOpenAiCompatibleUsage({
      usage: { prompt_tokens: 100, completion_tokens: 50, ...reasoning },
    });
    expect(usage.reasoningTokens).toBe(expected);
    expect(usage.completionTokens).toBe(50);
  });
});
