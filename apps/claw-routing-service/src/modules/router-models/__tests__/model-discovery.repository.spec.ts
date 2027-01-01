import { describe, expect, it, vi } from 'vitest';

import { ModelDiscoveryRepository } from '../repositories/model-discovery.repository';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const models = Array.from({ length: 1200 }, (_, index) => ({
  provider: 'OPENAI',
  modelKey: `made-up-${String(index)}`,
  displayName: 'Made up',
}));

function build(failOnCreate = false) {
  const table = () => ({
    findMany: vi.fn(async () => []),
    createMany: vi.fn(async () => {
      if (failOnCreate) throw new Error('database gone');
      return { count: 0 };
    }),
    updateMany: vi.fn(),
  });
  const tx = { routerModelRegistry: table(), modelDeployment: table() };
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  };
  return { tx, prisma, repository: new ModelDiscoveryRepository(prismaDouble(prisma)) };
}

describe('ModelDiscoveryRepository.importModels', () => {
  it('writes the whole catalogue in one transaction, in batches', async () => {
    const { tx, prisma, repository } = build();

    await repository.importModels(models);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.routerModelRegistry.createMany).toHaveBeenCalledTimes(3);
    expect(tx.modelDeployment.createMany).toHaveBeenCalledTimes(3);
  });

  it('fails as a whole, so nothing is half saved', async () => {
    const { repository } = build(true);

    await expect(repository.importModels(models)).rejects.toThrow('database gone');
  });
});
