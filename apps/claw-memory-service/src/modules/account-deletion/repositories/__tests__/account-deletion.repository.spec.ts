import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type Table = { findMany: ReturnType<typeof vi.fn>; deleteMany: ReturnType<typeof vi.fn> };

function table(rows: string[] = []): Table {
  let remaining = [...rows];
  return {
    findMany: vi.fn(async (args: { take: number }) =>
      remaining.slice(0, args.take).map((id) => ({ id })),
    ),
    deleteMany: vi.fn(async (args: { where: { id?: { in: string[] } } }) => {
      const ids = args.where.id?.in ?? [];
      const before = remaining.length;
      remaining = remaining.filter((id) => !ids.includes(id));
      return { count: before - remaining.length };
    }),
  };
}

function build(seed: Partial<Record<string, string[]>> = {}) {
  const tables = {
    memoryRecord: table(seed['memoryRecord']),
    memorySuggestion: table(seed['memorySuggestion']),
    memoryUsage: table(seed['memoryUsage']),
    memoryAuditLog: table(seed['memoryAuditLog']),
    workspaceObjectEmbedding: table(seed['workspaceObjectEmbedding']),
    contextPack: table(seed['contextPack']),
    contextPackItem: table(),
    contextPackVersion: table(),
    contextPackUsage: table(seed['contextPackUsage']),
    contextPackAttachment: table(seed['contextPackAttachment']),
  };
  const prisma = {
    ...tables,
    memoryPreference: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
  };
  return { tables, prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Memory AccountDeletionRepository', () => {
  it('looks rows up by the event user id only', async () => {
    const { tables, prisma, repository } = build();

    await repository.deleteAllForUser('user-1');

    for (const name of [
      'memoryRecord',
      'memorySuggestion',
      'memoryUsage',
      'memoryAuditLog',
      'workspaceObjectEmbedding',
      'contextPackUsage',
    ] as const) {
      expect(tables[name].findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1' } }),
      );
    }
    expect(tables.contextPackAttachment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { attachedBy: 'user-1' } }),
    );
    expect(tables.contextPack.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ userId: 'user-1' }, { ownerUserId: 'user-1' }] } }),
    );
    expect(prisma.memoryPreference.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
  });

  it('deletes by id and user together, and removes pack children before the pack', async () => {
    const { tables, repository } = build({
      memoryRecord: ['m1', 'm2'],
      contextPack: ['p1'],
      contextPackUsage: ['u1'],
    });

    const counts = await repository.deleteAllForUser('user-1');

    expect(tables.memoryRecord.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['m1', 'm2'] }, userId: 'user-1' },
    });
    expect(tables.contextPack.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['p1'] },
        OR: [{ userId: 'user-1' }, { ownerUserId: 'user-1' }],
      },
    });
    const childOrder = [tables.contextPackItem, tables.contextPackVersion, tables.contextPack].map(
      (entry) => entry.deleteMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(childOrder).toEqual([...childOrder].sort((a, b) => a - b));
    expect(tables.contextPackItem.deleteMany).toHaveBeenCalledWith({
      where: { contextPackId: { in: ['p1'] } },
    });
    expect(counts.memories).toBe(2);
    expect(counts.packs).toBe(1);
    expect(counts.preferences).toBe(1);
  });

  it('works through a large account in bounded batches', async () => {
    const ids = Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE * 2 + 7 }, (_, i) => `m${i}`);
    const { tables, repository } = build({ memoryRecord: ids });

    const counts = await repository.deleteAllForUser('user-1');

    expect(counts.memories).toBe(ids.length);
    expect(tables.memoryRecord.deleteMany).toHaveBeenCalledTimes(3);
    for (const call of tables.memoryRecord.deleteMany.mock.calls) {
      expect(
        (call[0] as { where: { id: { in: string[] } } }).where.id.in.length,
      ).toBeLessThanOrEqual(ACCOUNT_DELETION_BATCH_SIZE);
    }
  });

  it('a second run deletes nothing and succeeds', async () => {
    const { repository } = build({ memoryRecord: ['m1'], memoryAuditLog: ['a1'] });

    await repository.deleteAllForUser('user-1');
    const second = await repository.deleteAllForUser('user-1');

    expect(second).toMatchObject({ memories: 0, auditLogs: 0, packs: 0, embeddings: 0 });
  });

  it('propagates a database failure so the broker retries', async () => {
    const { tables, repository } = build({ memoryRecord: ['m1'] });
    tables.memoryRecord.deleteMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('connection lost');
  });

  it('completes on the retry after a partial failure', async () => {
    const { tables, repository } = build({
      memoryRecord: ['m1'],
      memorySuggestion: ['s1'],
      memoryAuditLog: ['a1'],
    });
    tables.memoryAuditLog.deleteMany.mockRejectedValueOnce(new Error('connection lost'));

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow('connection lost');
    const retry = await repository.deleteAllForUser('user-1');

    expect(retry.auditLogs).toBe(1);
    expect(retry.memories).toBe(0);
  });

  it('throws instead of silently stopping when the batch cap is reached', async () => {
    const { tables, repository } = build();
    tables.memoryRecord.findMany.mockResolvedValue(
      Array.from({ length: ACCOUNT_DELETION_BATCH_SIZE }, (_, i) => ({ id: `x${i}` })),
    );
    tables.memoryRecord.deleteMany.mockResolvedValue({ count: ACCOUNT_DELETION_BATCH_SIZE });

    await expect(repository.deleteAllForUser('user-1')).rejects.toThrow(
      'Account deletion batch limit reached',
    );
  });
});
