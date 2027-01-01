import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function delegate(ids: string[][]) {
  const findMany = vi.fn();
  for (const batch of ids) {
    findMany.mockResolvedValueOnce(batch.map((id) => ({ id })));
  }
  findMany.mockResolvedValue([]);
  return {
    findMany,
    deleteMany: vi.fn(async (args: { where: { userId?: string; id: { in: string[] } } }) => ({
      count: args.where.id.in.length,
    })),
  };
}

function build(options?: {
  image?: string[][];
  video?: string[][];
  audio?: string[][];
  project?: string[][];
}) {
  const prisma = {
    imageGeneration: delegate(options?.image ?? [['i1', 'i2']]),
    videoGeneration: delegate(options?.video ?? [['v1']]),
    audioGeneration: delegate(options?.audio ?? [['a1']]),
    videoProject: delegate(options?.project ?? [['p1']]),
  };
  return { prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Image AccountDeletionRepository', () => {
  it('deletes images, videos and audio of the user only', async () => {
    const { prisma, repository } = build();

    const counts = await repository.deleteAllForUser('user-1');

    expect(prisma.imageGeneration.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true },
      take: 500,
    });
    expect(prisma.imageGeneration.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { in: ['i1', 'i2'] } },
    });
    expect(prisma.videoGeneration.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { in: ['v1'] } },
    });
    expect(prisma.audioGeneration.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { in: ['a1'] } },
    });
    expect(counts.images.removed).toBe(2);
    expect(counts.videos.removed).toBe(1);
    expect(prisma.videoProject.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', id: { in: ['p1'] } },
    });
    expect(counts.audios.removed).toBe(1);
    expect(counts.videoProjects.removed).toBe(1);
  });

  it('never filters a delegate without the user id', async () => {
    const { prisma, repository } = build();

    await repository.deleteAllForUser('user-1');

    for (const model of [
      prisma.imageGeneration,
      prisma.videoGeneration,
      prisma.audioGeneration,
      prisma.videoProject,
    ]) {
      for (const call of model.findMany.mock.calls) {
        expect(call[0].where).toEqual({ userId: 'user-1' });
      }
      for (const call of model.deleteMany.mock.calls) {
        expect(call[0].where.userId).toBe('user-1');
      }
    }
  });

  it('second run finds nothing and deletes nothing', async () => {
    const { prisma, repository } = build({ image: [], video: [], audio: [], project: [] });

    const counts = await repository.deleteAllForUser('user-1');

    expect(counts.images).toEqual({ removed: 0, exhausted: false });
    expect(prisma.imageGeneration.deleteMany).not.toHaveBeenCalled();
    expect(prisma.videoGeneration.deleteMany).not.toHaveBeenCalled();
    expect(prisma.audioGeneration.deleteMany).not.toHaveBeenCalled();
    expect(prisma.videoProject.deleteMany).not.toHaveBeenCalled();
  });

  it('works through more than one batch', async () => {
    const full = Array.from({ length: 500 }, (_, index) => `i${String(index)}`);
    const { prisma, repository } = build({ image: [full, ['last']] });

    const counts = await repository.deleteAllForUser('user-1');

    expect(prisma.imageGeneration.deleteMany).toHaveBeenCalledTimes(2);
    expect(counts.images.removed).toBe(501);
  });

  it('propagates a database failure', async () => {
    const { prisma, repository } = build();
    prisma.videoGeneration.deleteMany.mockRejectedValueOnce(new Error('db down'));

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('db down');
  });

  it('after a partial failure the retry removes what is left', async () => {
    const { prisma, repository } = build({ image: [['i1']], video: [['v1']], audio: [['a1']] });
    prisma.audioGeneration.deleteMany.mockRejectedValueOnce(new Error('db down'));
    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('db down');

    prisma.audioGeneration.findMany.mockResolvedValueOnce([{ id: 'a1' }]);
    const counts = await repository.deleteAllForUser('user-1');

    expect(counts.audios.removed).toBe(1);
    expect(counts.images.removed).toBe(0);
  });
});
