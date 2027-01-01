import { describe, expect, it, vi } from 'vitest';
import { CostClass, ModelCostSource } from '../../../generated/prisma';
import {
  MODEL_COST_CACHE_WRITE_FILLS_V21,
  MODEL_COST_ROW_FILLS_V25,
} from '../constants/model-cost-seed-corrections.constants';
import { ModelCostSeedRepository } from '../repositories/model-cost-seed.repository';
import { ModelCostSeedService } from '../services/model-cost-seed.service';
import { type ModelCostSeedInput } from '../types/model-cost-seed.types';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const fill = {
  provider: 'OPENAI',
  modelKey: 'gpt-6-sol',
  inputPerMillionMicroUsd: 2_000_000,
  cacheWritePerMillionMicroUsd: 2_500_000,
};

const overrideRow = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'old',
  provider: 'OPENAI',
  modelKey: 'gpt-6-sol',
  version: 2,
  currency: 'USD',
  inputPerMillionMicroUsd: 2_000_000n,
  outputPerMillionMicroUsd: 10_000_000n,
  cachedInputPerMillionMicroUsd: 200_000n,
  cacheWritePerMillionMicroUsd: null,
  longContextThresholdTokens: 272_000n,
  longContextInputPerMillionMicroUsd: 4_000_000n,
  longContextCachedInputPerMillionMicroUsd: 400_000n,
  longContextOutputPerMillionMicroUsd: 15_000_000n,
  costClass: CostClass.PREMIUM,
  confidence: 'EXACT',
  source: ModelCostSource.ADMIN_OVERRIDE,
  isAdminOverride: true,
  isActive: true,
  activeKey: 'OPENAI:gpt-6-sol',
  effectiveFrom: new Date('2026-11-30T21:31:23.906Z'),
  createdAt: new Date('2026-11-30T21:31:23.906Z'),
  retiredAt: null,
  notes: 'Official list price (owner decision 2026-11-30)',
  ...overrides,
});

const run = async (current: Record<string, unknown> | null, applied = fill) => {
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
      findMany: vi.fn().mockResolvedValue([]),
      createMany: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(current),
      findFirst: vi.fn().mockResolvedValue({ version: 2 }),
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
    version: 21,
    checksum: 'c',
    entries: [],
    cacheWriteFills: [applied],
  });
  return { result, create, update };
};

describe('cache-write rate fill', () => {
  it('adds the rate to an administrator override and changes nothing else', async () => {
    const current = overrideRow();
    const { result, create, update } = await run(current);

    const { id: _id, createdAt: _createdAt, effectiveFrom: _from, ...kept } = current;
    expect(create).toHaveBeenCalledWith({
      data: { ...kept, version: 3, cacheWritePerMillionMicroUsd: 2_500_000n },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'old' },
      data: { isActive: false, activeKey: null, retiredAt: expect.any(Date) },
    });
    expect(result.repriced).toEqual([{ provider: 'OPENAI', modelKey: 'gpt-6-sol', version: 3 }]);
  });

  it.each([
    ['already names a cache-write rate', overrideRow({ cacheWritePerMillionMicroUsd: 9_000_000n })],
    ['names a zero cache-write rate', overrideRow({ cacheWritePerMillionMicroUsd: 0n })],
    ['has another input rate', overrideRow({ inputPerMillionMicroUsd: 3_000_000n })],
    ['has no input rate', overrideRow({ inputPerMillionMicroUsd: null })],
    ['does not exist', null],
  ])('leaves a model alone when its price %s', async (_label, current) => {
    const { result, create, update } = await run(current);

    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(result.repriced).toEqual([]);
  });

  it('lists exactly the seven GPT-6 models, each at 1.25 times its input rate', () => {
    expect(MODEL_COST_CACHE_WRITE_FILLS_V21.map((entry) => entry.modelKey)).toEqual([
      'gpt-6-astra',
      'gpt-6-sol',
      'gpt-6-luna',
      'gpt-6.1-sol',
      'gpt-6.1-terra',
      'gpt-6.2-sol',
      'gpt-6.2-astra',
    ]);
    for (const entry of MODEL_COST_CACHE_WRITE_FILLS_V21) {
      expect(entry.provider).toBe('OPENAI');
      expect(entry.cacheWritePerMillionMicroUsd).toBe(entry.inputPerMillionMicroUsd * 1.25);
    }
  });

  it('is handed to the repository on boot', async () => {
    const applyOnce = vi
      .fn()
      .mockResolvedValue({ outcome: 'APPLIED', inserted: 0, skipped: 0, repriced: [] });

    await new ModelCostSeedService({ applyOnce } as unknown as ModelCostSeedRepository).seed();

    const [input] = applyOnce.mock.calls[0] as [ModelCostSeedInput];
    expect(input.cacheWriteFills).toEqual([
      ...MODEL_COST_CACHE_WRITE_FILLS_V21,
      ...MODEL_COST_ROW_FILLS_V25,
    ]);
  });
});

describe('GPT-6 Astra row completion (v25)', () => {
  const astra = MODEL_COST_ROW_FILLS_V25[1];
  const incomplete = overrideRow({
    modelKey: 'gpt-6.3-astra-healthcare',
    inputPerMillionMicroUsd: 8_000_000n,
    longContextThresholdTokens: null,
    longContextInputPerMillionMicroUsd: null,
    longContextCachedInputPerMillionMicroUsd: null,
    longContextOutputPerMillionMicroUsd: null,
    costClass: CostClass.STANDARD,
  });

  it('adds the write rate and the long tier and raises the class, keeping the rest', async () => {
    const { create } = await run(incomplete, astra);

    const [{ data }] = create.mock.calls[0] as [{ data: Record<string, unknown> }];
    expect(data).toMatchObject({
      inputPerMillionMicroUsd: 8_000_000n,
      outputPerMillionMicroUsd: 10_000_000n,
      cacheWritePerMillionMicroUsd: 10_000_000n,
      longContextThresholdTokens: 272_000n,
      longContextInputPerMillionMicroUsd: 16_000_000n,
      longContextCachedInputPerMillionMicroUsd: 800_000n,
      longContextOutputPerMillionMicroUsd: 60_000_000n,
      costClass: CostClass.ULTRA,
      source: ModelCostSource.ADMIN_OVERRIDE,
    });
  });

  it('does nothing to a row that is already complete', async () => {
    const complete = overrideRow({
      inputPerMillionMicroUsd: 8_000_000n,
      cacheWritePerMillionMicroUsd: 10_000_000n,
      costClass: CostClass.ULTRA,
    });

    const { create } = await run(complete, astra);

    expect(create).not.toHaveBeenCalled();
  });
});
