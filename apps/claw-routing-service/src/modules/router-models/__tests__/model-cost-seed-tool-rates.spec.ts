import { buildToolRateFills } from '../constants/model-cost-seed-tool-rates.constants';
import { MODEL_COST_SEED_ENTRIES } from '../constants/model-cost-seed.constants';
import { type ModelCostSeedEntry } from '../types/model-cost-seed.types';

const entry = (provider: string, modelKey: string, over: Partial<ModelCostSeedEntry> = {}) =>
  ({
    provider,
    modelKey,
    inputPerMillionMicroUsd: 1,
    outputPerMillionMicroUsd: 1,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    costClass: 'LOW',
    ...over,
  }) as ModelCostSeedEntry;

describe('buildToolRateFills', () => {
  it('prices one search per vendor from the research price cards', () => {
    const fills = buildToolRateFills([
      entry('ANTHROPIC', 'claude-sonnet-5'),
      entry('OPENAI', 'gpt-5.5'),
      entry('GROK', 'grok-4.5'),
      entry('GEMINI', 'gemini-3.6-flash'),
    ]);
    expect(fills.map((f) => [f.provider, f.searchCallPerUnitMicroUsd])).toEqual([
      ['ANTHROPIC', 10_000],
      ['OPENAI', 10_000],
      ['GROK', 5_000],
      ['GEMINI', 14_000],
    ]);
  });

  it('leaves Gemini 2.x unpriced because it bills per prompt at another price', () => {
    expect(buildToolRateFills([entry('GEMINI', 'gemini-2.5-pro')])).toEqual([]);
  });

  it('leaves out image, speech, video and per-unit models and other providers', () => {
    expect(
      buildToolRateFills([
        entry('OPENAI', 'gpt-image-1'),
        entry('OPENAI', 'gpt-4o-mini-tts'),
        entry('OPENAI', 'gpt-4'),
        entry('GROK', 'grok-imagine-video'),
        entry('GEMINI', 'gemini-3-pro-image', { imagePerUnitMicroUsd: 5 }),
        entry('DEEPSEEK', 'deepseek-chat'),
        entry('OPENROUTER', 'anthropic/claude-sonnet-5'),
      ]),
    ).toEqual([]);
  });

  it('prices one code execution per vendor in its own column, Gemini as a known zero', () => {
    const fills = buildToolRateFills([
      entry('ANTHROPIC', 'claude-sonnet-5'),
      entry('OPENAI', 'gpt-5.5'),
      entry('GROK', 'grok-4.5'),
      entry('GEMINI', 'gemini-3.6-flash'),
    ]);
    expect(fills.map((f) => [f.provider, f.codeRunPerUnitMicroUsd])).toEqual([
      // $0.05 per container hour, 5-minute minimum = 4166.67, rounded up.
      ['ANTHROPIC', 4_167],
      // the 1 GB container, $0.03 per 20-minute session.
      ['OPENAI', 30_000],
      ['GROK', 5_000],
      // no runtime fee: a price of zero, not a missing price.
      ['GEMINI', 0],
    ]);
  });

  it('writes a search price above zero on every fill and a whole-number code price', () => {
    const fills = buildToolRateFills(MODEL_COST_SEED_ENTRIES);
    expect(fills.length).toBeGreaterThan(0);
    for (const fill of fills) {
      expect(Object.keys(fill).sort()).toEqual([
        'codeRunPerUnitMicroUsd',
        'modelKey',
        'provider',
        'searchCallPerUnitMicroUsd',
      ]);
      expect(fill.searchCallPerUnitMicroUsd).toBeGreaterThan(0);
      expect(Number.isSafeInteger(fill.codeRunPerUnitMicroUsd)).toBe(true);
    }
  });
});
