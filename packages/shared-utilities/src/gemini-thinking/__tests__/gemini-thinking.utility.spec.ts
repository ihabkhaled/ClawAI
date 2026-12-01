import { describe, expect, it } from 'vitest';

import { geminiThinkingSetting, unreportedOutputTokens } from '../gemini-thinking.utility';

describe('geminiThinkingSetting', () => {
  it.each([
    ['gemini-2.5-flash', 'none', 0],
    ['gemini-2.5-pro', 'low', 2048],
    ['gemini-3-flash-preview', 'minimal', 0],
    ['gemini-3.5-flash', 'minimal', 0],
    ['gemini-3.6-flash', 'minimal', 0],
    ['gemini-3.7-flash', 'low', 0],
    ['gemini-3.8-flash', 'low', 0],
    ['gemini-3.1-pro-preview', 'low', 2048],
    ['gemini-3-pro-preview', 'low', 2048],
    ['models/gemini-3.1-pro-preview', 'low', 2048],
  ])('gives %s the measured effort %s and %i extra output tokens', (model, effort, extra) => {
    expect(geminiThinkingSetting('GEMINI', model)).toEqual({
      reasoningEffort: effort,
      extraOutputTokens: extra,
    });
  });

  it.each(['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemma-4'])(
    'sends nothing for %s',
    (model) => {
      expect(geminiThinkingSetting('GEMINI', model)).toEqual({ extraOutputTokens: 0 });
    },
  );

  it('speaks for the Gemini connector only', () => {
    expect(geminiThinkingSetting('OPENROUTER', 'google/gemini-3-flash-preview')).toEqual({
      extraOutputTokens: 0,
    });
    expect(geminiThinkingSetting('OLLAMA', 'gemini-3-flash-preview')).toEqual({
      extraOutputTokens: 0,
    });
  });
});

describe('unreportedOutputTokens', () => {
  // Real usage blocks, Gemini's OpenAI-compatible surface, measured 2026-12-01.
  it.each([
    ['3 Flash, no setting', 2171, 269, 3277, 837],
    ['3.1 Pro at low, cut off', 2171, 175, 3703, 1357],
    ['3 Flash, nothing but thinking', 2171, 0, 2207, 36],
    ['3.1 Flash Lite', 2171, 179, 2350, 0],
  ])('%s', (_name, prompt, completion, total, hidden) => {
    expect(
      unreportedOutputTokens({
        usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: total },
      }),
    ).toBe(hidden);
  });

  it('is 0 when completion already holds the reasoning tokens, so nothing is counted twice', () => {
    expect(
      unreportedOutputTokens({
        usage: {
          prompt_tokens: 100,
          completion_tokens: 900,
          total_tokens: 1000,
          completion_tokens_details: { reasoning_tokens: 700 },
        },
      }),
    ).toBe(0);
  });

  it.each([
    null,
    'x',
    {},
    { usage: null },
    { usage: { prompt_tokens: 5 } },
    { usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 3 } },
    { usage: { prompt_tokens: -1, completion_tokens: 5, total_tokens: 30 } },
    { usage: { prompt_tokens: '5', completion_tokens: 5, total_tokens: 30 } },
    { prompt_eval_count: 10, eval_count: 20 },
  ])('is 0 for a body that does not state all three totals honestly (%j)', (body) => {
    expect(unreportedOutputTokens(body)).toBe(0);
  });
});
