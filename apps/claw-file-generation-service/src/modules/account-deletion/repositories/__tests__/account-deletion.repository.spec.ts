import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build(batches: string[][]) {
  const findMany = vi.fn();
  for (const batch of batches) {
    findMany.mockResolvedValueOnce(batch.map((id) => ({ id })));
  }
  findMany.mockResolvedValue([]);
  const deleteMany = vi.fn(async (args: { where: { id: { in: string[] } } }) => ({
    count: args.where.id.in.length,
  }));
  const prisma = {
    fileGeneration: { findMany, deleteMany },
    tunableSetting: { updateMany: vi.fn(async () => ({ count: 0 })) },
    tunableSettingHistory: { updateMany: vi.fn(async () => ({ count: 0 })) },
  };
  return { prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('FileGeneration AccountDeletionRepository', () => {
  it('deletes the generations of the user only, by id, in bounded batches', async () => {
    const { prisma, repository } = build([['g1', 'g2']]);

    const counts = await repository.deleteAllForUser('user-1');

    expect(prisma.fileGeneration.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true },
      take: 500,
    });
    expect(prisma.fileGeneration.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { in: ['g1', 'g2'] } },
    });
    expect(counts.generations).toEqual({ removed: 2, exhausted: false });
  });

  it('takes the account id of a deleted admin off the settings they changed', async () => {
    const { prisma, repository } = build([]);

    await repository.deleteAllForUser('admin-1');

    expect(prisma.tunableSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedByUserId: 'admin-1' },
      data: { updatedByUserId: null },
    });
    expect(prisma.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'admin-1' },
      data: { actorUserId: null },
    });
  });

  it('second run finds nothing and deletes nothing', async () => {
    const { prisma, repository } = build([]);

    const counts = await repository.deleteAllForUser('user-1');

    expect(counts.generations).toEqual({ removed: 0, exhausted: false });
    expect(prisma.fileGeneration.deleteMany).not.toHaveBeenCalled();
  });

  it('works through more than one batch', async () => {
    const full = Array.from({ length: 500 }, (_, index) => `g${String(index)}`);
    const { prisma, repository } = build([full, ['last']]);

    const counts = await repository.deleteAllForUser('user-1');

    expect(prisma.fileGeneration.deleteMany).toHaveBeenCalledTimes(2);
    expect(counts.generations.removed).toBe(501);
  });

  it('propagates a database failure, and the retry completes the work', async () => {
    const { prisma, repository } = build([['g1']]);
    prisma.fileGeneration.deleteMany.mockRejectedValueOnce(new Error('db down'));
    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('db down');

    prisma.fileGeneration.findMany.mockResolvedValueOnce([{ id: 'g1' }]);
    const counts = await repository.deleteAllForUser('user-1');

    expect(counts.generations.removed).toBe(1);
  });
});
