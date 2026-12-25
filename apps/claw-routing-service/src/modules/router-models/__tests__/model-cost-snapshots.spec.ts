import { describe, expect, it, vi } from 'vitest';

import { resolveSnapshotsSchema } from '../dto/resolve-snapshots.dto';
import { ModelCostSnapshotsService } from '../services/model-cost-snapshots.service';
import { ModelCostService } from '../services/model-cost.service';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ PAYG_FALLBACK_PRICING_ENABLED: true }) },
}));

const row = (modelKey: string, input: number) => ({
  provider: 'OPENAI',
  modelKey,
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: BigInt(input),
  outputPerMillionMicroUsd: BigInt(input * 2),
  costClass: 'CHEAP',
  source: 'SEED',
  isAdminOverride: false,
  effectiveFrom: new Date(0),
  lastVerifiedAt: null,
});
const rows = [row('gpt-made-up', 10), row('models/decorated-made-up', 20)];
const repository = () => ({
  findActive: vi.fn(
    async (_provider: string, key: string) => rows.find((item) => item.modelKey === key) ?? null,
  ),
  findActiveForProvider: vi.fn(async () => rows),
  findMostExpensiveForProvider: vi.fn(async () => rows[1]),
});
const asked = [
  'gpt-made-up',
  'gpt-made-up-2025-01-01',
  'decorated-made-up',
  'unknown-a',
  'unknown-b',
].map((model) => ({ provider: 'OPENAI', model }));

describe('ModelCostService.getSnapshots', () => {
  it('answers what one-by-one lookups answer, reading each provider once', async () => {
    const singles = new ModelCostService(repository() as never);
    const expected = [];
    for (const { provider, model } of asked) {
      expected.push(await singles.getSnapshot(provider, model));
    }
    const many = repository();

    const answered = await new ModelCostSnapshotsService(many as never).getSnapshots(asked);

    // Same rates as one by one, named as asked: the caller matches answers by these names.
    expect(answered).toEqual(expected.map((snapshot, i) => ({ ...snapshot, ...asked[i] })));
    expect(many.findActive).not.toHaveBeenCalled();
    expect(many.findActiveForProvider).toHaveBeenCalledTimes(1);
    expect(many.findMostExpensiveForProvider).toHaveBeenCalledTimes(1);
  });

  it('names a dated or prefixed id as it was asked, not as the price row', async () => {
    const aliased = ['gpt-made-up-2025-01-01', 'decorated-made-up'].map((model) => ({
      provider: 'OPENAI',
      model,
    }));

    const answered = await new ModelCostSnapshotsService(repository() as never).getSnapshots(
      aliased,
    );

    expect(answered.map(({ provider, model }) => ({ provider, model }))).toEqual(aliased);
    expect(answered.map((snapshot) => snapshot.inputPerMillionMicroUsd)).toEqual([10, 20]);
  });

  it('refuses an empty list and more than the lookup limit', () => {
    expect(resolveSnapshotsSchema.safeParse({ models: [] }).success).toBe(false);
    const tooMany = Array.from({ length: 301 }, () => asked[0]);
    expect(resolveSnapshotsSchema.safeParse({ models: tooMany }).success).toBe(false);
  });
});
