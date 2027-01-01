import { vi } from 'vitest';
import { CostClass, ModelCostSource } from '../../../generated/prisma';
import { MODEL_COST_SEED_ENTRIES } from '../constants/model-cost-seed.constants';
import {
  MODEL_COST_CORRECTIONS_V20,
  MODEL_COST_NEW_ENTRIES_V20,
} from '../constants/model-cost-seed-corrections.constants';
import { COST_CLASSES_CHEAPEST_FIRST } from '../constants/model-cost.constants';
import { ModelCostSeedRepository } from '../repositories/model-cost-seed.repository';
import type { ModelCostSeedEntry } from '../types/model-cost-seed.types';
import { applySeedCorrections } from '../utilities/model-cost-seed-correction.utility';

// Seed v20: the production price corrections of 2026-11-30. The table, with a source URL per row,
// is docs/changes/2026-11-30-production-price-corrections.md.
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const entry = (provider: string, modelKey: string): ModelCostSeedEntry | undefined =>
  MODEL_COST_SEED_ENTRIES.find((e) => e.provider === provider && e.modelKey === modelKey);

describe('Google cached-audio rates (ai.google.dev/gemini-api/docs/pricing, 2026-11-30)', () => {
  it.each([
    ['gemini-2.5-flash-lite', 10_000, 30_000],
    ['gemini-3.1-flash-lite', 25_000, 50_000],
    ['gemini-3-flash-preview', 50_000, 100_000],
  ])('%s: cached text and cached audio are priced apart', (key, cachedText, cachedAudio) => {
    expect(entry('GEMINI', key)).toMatchObject({
      cachedInputPerMillionMicroUsd: cachedText,
      cachedAudioInputPerMillionMicroUsd: cachedAudio,
      supersedesSeededPrice: true,
    });
  });
});

describe('long-prompt tiers', () => {
  it.each([
    ['GEMINI', 'gemini-3.1-pro-preview', 200_000, 4_000_000, 400_000, 18_000_000],
    ['OPENROUTER', 'google/gemini-2.5-pro', 200_000, 2_500_000, 250_000, 15_000_000],
    ['OPENROUTER', 'google/gemini-3.1-pro-preview', 200_000, 4_000_000, 400_000, 18_000_000],
    ['OPENAI', 'gpt-5.4', 272_000, 5_000_000, 500_000, 22_500_000],
    ['OPENAI', 'gpt-5.5-pro', 272_000, 60_000_000, null, 270_000_000],
    ['GROK', 'grok-4.7', 200_000, 4_000_000, 1_000_000, 12_000_000],
    ['ANTHROPIC', 'claude-haiku-5-5', 100_000, 500_000, 50_000, 2_500_000],
  ])('%s %s steps up above %i tokens', (provider, key, threshold, input, cached, output) => {
    expect(entry(provider, key)?.longContext).toEqual({
      thresholdTokens: threshold,
      inputPerMillionMicroUsd: input,
      cachedInputPerMillionMicroUsd: cached,
      outputPerMillionMicroUsd: output,
    });
  });

  it('leaves gemini-2.5-pro flat: from 2026-12-01 Google bills it as 3.8 Flash, which has no tier', () => {
    expect(entry('GEMINI', 'gemini-2.5-pro')?.longContext).toBeUndefined();
  });

  it('never states a tier cheaper than the base price', () => {
    for (const e of MODEL_COST_SEED_ENTRIES) {
      if (e.longContext === undefined) continue;
      expect(e.longContext.thresholdTokens, e.modelKey).toBeGreaterThan(0);
      expect(e.longContext.inputPerMillionMicroUsd, e.modelKey).toBeGreaterThanOrEqual(
        e.inputPerMillionMicroUsd,
      );
      expect(e.longContext.outputPerMillionMicroUsd, e.modelKey).toBeGreaterThanOrEqual(
        e.outputPerMillionMicroUsd,
      );
    }
  });
});

describe('corrections and new rows', () => {
  it('flags every corrected entry to supersede a seeded price, and no entry twice', () => {
    const keys = MODEL_COST_CORRECTIONS_V20.map((c) => `${c.provider}:${c.modelKey}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const correction of MODEL_COST_CORRECTIONS_V20) {
      expect(entry(correction.provider, correction.modelKey)).toMatchObject({
        ...correction.rates,
        supersedesSeededPrice: true,
      });
    }
  });

  it('prices the three image models whose input rate was wrong', () => {
    expect(entry('GEMINI', 'gemini-3.1-flash-image')?.inputPerMillionMicroUsd).toBe(500_000);
    expect(entry('GEMINI', 'gemini-3.1-flash-image-preview')?.inputPerMillionMicroUsd).toBe(
      500_000,
    );
    expect(entry('GEMINI', 'gemini-3.1-flash-lite-image')?.inputPerMillionMicroUsd).toBe(250_000);
  });

  it('bills OpenRouter gpt-audio input at its audio price', () => {
    expect(entry('OPENROUTER', 'openai/gpt-audio')?.audioInputPerMillionMicroUsd).toBe(32_000_000);
  });

  // The class is the stand-in row's own, so adding the price changes nobody's plan.
  it.each([
    ['GEMINI', 'gemini-3.1-pro-preview-customtools', 2_000_000, 12_000_000, CostClass.PREMIUM],
    ['ANTHROPIC', 'claude-sonnet-5-5', 2_000_000, 10_000_000, CostClass.ULTRA],
    ['ANTHROPIC', 'claude-haiku-5-5', 100_000, 500_000, CostClass.ULTRA],
  ])('replaces the stand-in price of %s %s', (provider, key, input, output, costClass) => {
    expect(entry(provider, key)).toMatchObject({
      inputPerMillionMicroUsd: input,
      outputPerMillionMicroUsd: output,
      costClass,
      replacesFallbackRate: true,
    });
  });

  it('adds exactly three new rows', () => {
    expect(MODEL_COST_NEW_ENTRIES_V20).toHaveLength(3);
  });

  it('fails loudly on a correction that names no base entry', () => {
    expect(() =>
      applySeedCorrections([], [{ provider: 'OPENAI', modelKey: 'no-such-model', rates: {} }]),
    ).toThrow('seed correction without a base entry: OPENAI:no-such-model');
  });
});

describe('superseding a seeded price', () => {
  const corrected: ModelCostSeedEntry = {
    provider: 'OPENROUTER',
    modelKey: 'vendor/model',
    inputPerMillionMicroUsd: 50_000,
    outputPerMillionMicroUsd: 250_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    costClass: CostClass.CHEAP,
    longContext: {
      thresholdTokens: 200_000,
      inputPerMillionMicroUsd: 100_000,
      cachedInputPerMillionMicroUsd: null,
      outputPerMillionMicroUsd: 500_000,
    },
    supersedesSeededPrice: true,
  };

  const active = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: 'old',
    provider: 'OPENROUTER',
    modelKey: 'vendor/model',
    version: 1,
    inputPerMillionMicroUsd: 150_000n,
    outputPerMillionMicroUsd: 600_000n,
    cachedInputPerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
    source: ModelCostSource.SEED,
    isAdminOverride: false,
    ...overrides,
  });

  const run = async (current: Record<string, unknown>) => {
    const create = vi.fn().mockResolvedValue(undefined);
    const update = vi.fn().mockResolvedValue({});
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      seedExecution: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
      },
      modelCostVersion: {
        findMany: vi.fn().mockResolvedValue([{ provider: 'OPENROUTER', modelKey: 'vendor/model' }]),
        createMany: vi.fn(),
        findUnique: vi.fn().mockResolvedValue(current),
        findFirst: vi.fn().mockResolvedValue({ version: 1 }),
        update,
        create,
      },
    };
    const repository = new ModelCostSeedRepository(
      prismaDouble({
        $transaction: async (work: (tx: unknown) => unknown) => work(transaction),
      }),
    );
    const result = await repository.applyOnce({
      name: 'seed',
      version: 20,
      checksum: 'c',
      entries: [corrected],
    });
    return { result, create, update };
  };

  it('never gives the new version a lower cost class than the row it replaces', async () => {
    const { create } = await run(active());
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      version: 2,
      costClass: CostClass.STANDARD,
      longContextThresholdTokens: 200_000n,
      longContextOutputPerMillionMicroUsd: 500_000n,
    });
    expect(COST_CLASSES_CHEAPEST_FIRST.indexOf(CostClass.STANDARD)).toBeGreaterThan(
      COST_CLASSES_CHEAPEST_FIRST.indexOf(CostClass.CHEAP),
    );
  });

  it('may raise a class', async () => {
    const { create } = await run(active({ costClass: CostClass.FREE }));
    expect(create.mock.calls[0]?.[0].data.costClass).toBe(CostClass.CHEAP);
  });

  it.each([
    ['an administrator override', { isAdminOverride: true, source: 'ADMIN_OVERRIDE' }],
    ['a synced price', { source: 'PROVIDER_SYNC' }],
  ])('never touches %s', async (_label, overrides) => {
    const { result, create, update } = await run(active(overrides));
    expect(result.repriced).toEqual([]);
    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
