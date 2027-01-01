import { describe, expect, it, vi } from 'vitest';
import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build(options: { inserted?: number; batches?: string[][] } = {}) {
  const batches = [...(options.batches ?? [[]])];
  const prisma = {
    threadDeletedAccount: {
      createMany: vi.fn().mockResolvedValue({ count: options.inserted ?? 1 }),
      findUnique: vi.fn(),
    },
    threadGenerationJob: {
      findMany: vi.fn(async () => (batches.shift() ?? []).map((id) => ({ id }))),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  return { prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Thread Generation AccountDeletionRepository', () => {
  it('stores only a digest tombstone and erases the jobs of that account in batches', async () => {
    const { prisma, repository } = build({ batches: [['j1', 'j2'], ['j3'], []] });

    await expect(
      repository.applyDeletion('account-private-1', 'event-1', new Date()),
    ).resolves.toEqual({ firstTime: true, complete: true });

    const tombstone = prisma.threadDeletedAccount.createMany.mock.calls[0]?.[0];
    expect(tombstone?.data[0].accountHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tombstone?.data[0].accountHash).not.toBe('account-private-1');
    expect(prisma.threadGenerationJob.findMany).toHaveBeenCalledWith({
      where: { ownerId: 'account-private-1' },
      select: { id: true },
      take: 20,
    });
    expect(prisma.threadGenerationJob.deleteMany).toHaveBeenNthCalledWith(1, {
      where: { ownerId: 'account-private-1', id: { in: ['j1', 'j2'] } },
    });
    expect(prisma.threadGenerationJob.deleteMany).toHaveBeenNthCalledWith(2, {
      where: { ownerId: 'account-private-1', id: { in: ['j3'] } },
    });
  });

  it('only ever filters by the deleted owner', async () => {
    const { prisma, repository } = build({ batches: [['j1'], []] });
    await repository.applyDeletion('account-private-1', 'event-1', new Date());
    for (const call of [
      ...prisma.threadGenerationJob.findMany.mock.calls,
      ...prisma.threadGenerationJob.deleteMany.mock.calls,
    ]) {
      expect((call[0] as { where: { ownerId: string } }).where.ownerId).toBe('account-private-1');
    }
  });

  it('erases again on a repeated event (round 1 or 2) and reports it as not new', async () => {
    const { prisma, repository } = build({ inserted: 0, batches: [['late-job'], []] });

    await expect(
      repository.applyDeletion('account-private-1', 'event-1', new Date()),
    ).resolves.toEqual({ firstTime: false, complete: true });
    expect(prisma.threadGenerationJob.deleteMany).toHaveBeenCalledTimes(1);
  });

  it('does no delete when nothing is left, so a repeated event is cheap', async () => {
    const { prisma, repository } = build({ inserted: 0, batches: [[]] });
    await repository.applyDeletion('account-private-1', 'event-1', new Date());
    expect(prisma.threadGenerationJob.deleteMany).not.toHaveBeenCalled();
  });

  it('fails when jobs are still left after the batch cap, so the broker delivers it again', async () => {
    const prisma = {
      threadDeletedAccount: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      threadGenerationJob: {
        findMany: vi.fn().mockResolvedValue([{ id: 'j' }]),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const repository = new AccountDeletionRepository(prismaDouble(prisma));
    await expect(repository.applyDeletion('account-private-1', 'e', new Date())).resolves.toEqual({
      firstTime: true,
      complete: false,
    });
    expect(prisma.threadGenerationJob.findMany).toHaveBeenCalledTimes(500);
  });

  it('lets a database failure propagate', async () => {
    const { prisma, repository } = build({ batches: [['j1']] });
    prisma.threadGenerationJob.deleteMany.mockRejectedValue(new Error('db down'));
    await expect(repository.applyDeletion('account-private-1', 'e', new Date())).rejects.toThrow(
      'db down',
    );
  });
});
