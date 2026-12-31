import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CostClass, CostConfidence, ModelCostSource } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type ModelCostPublishRequest } from '../../types/model-cost.types';
import { ModelCostRepository } from '../model-cost.repository';

describe.skipIf(!specDatabaseUrl)('ModelCostRepository on PostgreSQL', () => {
  let repository: ModelCostRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new ModelCostRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const price = (
    provider: string,
    modelKey: string,
    input: bigint | undefined,
    output: bigint | undefined,
    over: Partial<ModelCostPublishRequest> = {},
  ): ModelCostPublishRequest => ({
    provider,
    modelKey,
    currency: 'USD',
    inputPerMillionMicroUsd: input,
    outputPerMillionMicroUsd: output,
    confidence: CostConfidence.EXACT,
    source: ModelCostSource.SEED,
    isAdminOverride: false,
    createdByUserId: null,
    localComputeOwnership: null,
    notes: null,
    ...over,
  });

  it('versions a price, keeping the rates the new one does not mention', async () => {
    const provider = randomUUID();
    const first = await repository.publish(
      price(provider, 'm', 1_000_000n, 2_000_000n, { costClass: CostClass.PREMIUM }),
    );
    const second = await repository.publish(price(provider, 'm', 3_000_000n, undefined));

    expect(second).toMatchObject({
      version: 2,
      inputPerMillionMicroUsd: 3_000_000n,
      outputPerMillionMicroUsd: 2_000_000n,
      costClass: CostClass.PREMIUM,
      isActive: true,
    });
    expect((await repository.findActive(provider, 'm'))?.id).toBe(second.id);
    const versions = await repository.listVersions(provider, 'm');
    expect(versions.map((row) => row.version)).toEqual([2, 1]);
    expect(versions[1]).toMatchObject({ id: first.id, isActive: false, activeKey: null });
    expect(versions[1]?.retiredAt).toBeInstanceOf(Date);
    expect(await repository.findActiveForProvider(provider)).toHaveLength(1);
    expect((await repository.listActive()).filter((row) => row.provider === provider)).toHaveLength(
      1,
    );

    await repository.touchVerified(first.id);
    expect((await repository.listVersions(provider, 'm'))[1]?.lastVerifiedAt).toBeInstanceOf(Date);
    await expect(repository.touchVerified('missing')).rejects.toThrow('ModelCostVersion');
  });

  it('picks the dearest text rate of a provider by the combined price', async () => {
    const provider = randomUUID();
    expect(await repository.findMostExpensiveForProvider(provider)).toBeNull();
    await repository.publish(price(provider, 'cheap-in', 1n, 900n));
    await repository.publish(price(provider, 'dear-in', 500n, 100n));
    await repository.publish(price(provider, 'live-audio-realtime', 9000n, 9000n));
    await repository.publish(price(provider, 'free-out', 9000n, 0n));
    await repository.publish(
      price(provider, 'painter', 9000n, 9000n, { imagePerUnitMicroUsd: 5n }),
    );

    expect((await repository.findMostExpensiveForProvider(provider))?.modelKey).toBe('cheap-in');
  });
});
