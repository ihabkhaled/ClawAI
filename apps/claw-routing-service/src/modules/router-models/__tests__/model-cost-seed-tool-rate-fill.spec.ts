import { describe, expect, it, vi } from 'vitest';
import { CostClass, ModelCostSource } from '../../../generated/prisma';
import { MODEL_COST_TOOL_RATE_FILLS_V22 } from '../constants/model-cost-seed-tool-rates.constants';
import { ModelCostSeedRepository } from '../repositories/model-cost-seed.repository';
import { ModelCostSeedService } from '../services/model-cost-seed.service';
import { type ModelCostSeedInput } from '../types/model-cost-seed.types';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const fill = {
  provider: 'GEMINI',
  modelKey: 'gemini-3.6-flash',
  searchCallPerUnitMicroUsd: 14_000,
  codeRunPerUnitMicroUsd: 0,
};

const row = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'old',
  provider: 'GEMINI',
  modelKey: 'gemini-3.6-flash',
  version: 2,
  currency: 'USD',
  inputPerMillionMicroUsd: 300_000n,
  outputPerMillionMicroUsd: 2_500_000n,
  searchCallPerUnitMicroUsd: null,
  codeRunPerUnitMicroUsd: null,
  costClass: CostClass.CHEAP,
  confidence: 'EXACT',
  source: ModelCostSource.SEED,
  isAdminOverride: false,
  isActive: true,
  activeKey: 'GEMINI:gemini-3.6-flash',
  effectiveFrom: new Date('2026-11-30T21:31:23.906Z'),
  createdAt: new Date('2026-11-30T21:31:23.906Z'),
  retiredAt: null,
  notes: null,
  ...overrides,
});

const run = async (current: Record<string, unknown> | null) => {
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
    version: 22,
    checksum: 'c',
    entries: [],
    toolRateFills: [fill],
  });
  return { result, create, update };
};

describe('vendor tool rate fill', () => {
  it('adds both rates, the code rate as a known zero, and changes nothing else', async () => {
    const current = row();
    const { result, create } = await run(current);

    const { id: _id, createdAt: _createdAt, effectiveFrom: _from, ...kept } = current;
    expect(create).toHaveBeenCalledWith({
      data: {
        ...kept,
        version: 3,
        searchCallPerUnitMicroUsd: 14_000n,
        codeRunPerUnitMicroUsd: 0n,
      },
    });
    expect(result.repriced).toEqual([
      { provider: 'GEMINI', modelKey: 'gemini-3.6-flash', version: 3 },
    ]);
  });

  it('keeps a search rate the row already names and fills only the code rate', async () => {
    const current = row({ searchCallPerUnitMicroUsd: 25_000n });
    const { create } = await run(current);

    const { id: _id, createdAt: _createdAt, effectiveFrom: _from, ...kept } = current;
    expect(create).toHaveBeenCalledWith({
      data: { ...kept, version: 3, codeRunPerUnitMicroUsd: 0n },
    });
  });

  it.each([
    ['names both rates', row({ searchCallPerUnitMicroUsd: 1n, codeRunPerUnitMicroUsd: 1n })],
    [
      'names a zero code rate and a search rate',
      row({ searchCallPerUnitMicroUsd: 0n, codeRunPerUnitMicroUsd: 0n }),
    ],
    ['does not exist', null],
  ])('leaves a model alone when its price %s', async (_label, current) => {
    const { result, create, update } = await run(current);

    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(result.repriced).toEqual([]);
  });

  it('is handed to the repository on boot', async () => {
    const applyOnce = vi
      .fn()
      .mockResolvedValue({ outcome: 'APPLIED', inserted: 0, skipped: 0, repriced: [] });

    await new ModelCostSeedService({ applyOnce } as unknown as ModelCostSeedRepository).seed();

    const [input] = applyOnce.mock.calls[0] as [ModelCostSeedInput];
    expect(input.toolRateFills).toBe(MODEL_COST_TOOL_RATE_FILLS_V22);
  });
});
