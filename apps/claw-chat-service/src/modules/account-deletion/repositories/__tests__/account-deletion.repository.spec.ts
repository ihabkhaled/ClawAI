import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const count = (n: number) => vi.fn().mockResolvedValue({ count: n });

function buildRepository() {
  const prisma = {
    chatShare: {
      findMany: vi.fn().mockResolvedValue([{ id: 's1' }, { id: 's2' }]),
      deleteMany: count(2),
    },
    chatShareMessage: { deleteMany: count(7) },
    chatShareMessageAsset: {
      findMany: vi.fn().mockResolvedValue([{ storedFileId: 'f1' }, { storedFileId: 'f2' }]),
      deleteMany: count(2),
    },
    chatThread: {
      findMany: vi.fn().mockResolvedValue([{ id: 't1' }, { id: 't2' }]),
      deleteMany: count(2),
    },
    chatMessage: {
      findMany: vi.fn().mockResolvedValue([{ id: 'm1' }, { id: 'm2' }]),
      deleteMany: count(2),
    },
    messageAttachment: { deleteMany: count(3) },
    fileDeliveryRecord: {
      findMany: vi.fn().mockResolvedValue([{ id: 'd1' }]),
      deleteMany: count(1),
    },
    chatMessageContextReceipt: {
      findMany: vi.fn().mockResolvedValue([{ id: 'r1' }]),
      deleteMany: count(1),
    },
    turnCharge: { deleteMany: count(2) },
    backgroundRun: { deleteMany: count(0) },
    promptTemplate: {
      findMany: vi.fn().mockResolvedValue([{ id: 'p1' }]),
      deleteMany: count(1),
    },
    chatDailyUsage: { deleteMany: count(4) },
    tunableSettingHistory: { updateMany: count(2) },
    tunableSetting: { updateMany: count(1) },
  };
  return { prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Chat AccountDeletionRepository', () => {
  it('lists the shares of the user only, with their copies', async () => {
    const { prisma, repository } = buildRepository();

    const batch = await repository.findShareBatch('user-1', 500);

    expect(prisma.chatShare.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerUserId: 'user-1' }, take: 500 }),
    );
    expect(prisma.chatShareMessageAsset.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { message: { chatShareId: { in: ['s1', 's2'] } } } }),
    );
    expect(batch).toEqual({ shareIds: ['s1', 's2'], storedFileIds: ['f1', 'f2'] });
  });

  it('reads no assets when the user has no share', async () => {
    const { prisma, repository } = buildRepository();
    prisma.chatShare.findMany.mockResolvedValue([]);

    expect(await repository.findShareBatch('user-1', 500)).toEqual({
      shareIds: [],
      storedFileIds: [],
    });
    expect(prisma.chatShareMessageAsset.findMany).not.toHaveBeenCalled();
  });

  it('deletes shares children first, every clause owned by the user', async () => {
    const { prisma, repository } = buildRepository();

    const removed = await repository.deleteShares('user-1', ['s1', 's2']);

    expect(prisma.chatShareMessageAsset.deleteMany).toHaveBeenCalledWith({
      where: { message: { chatShareId: { in: ['s1', 's2'] }, share: { ownerUserId: 'user-1' } } },
    });
    expect(prisma.chatShareMessage.deleteMany).toHaveBeenCalledWith({
      where: { chatShareId: { in: ['s1', 's2'] }, share: { ownerUserId: 'user-1' } },
    });
    expect(prisma.chatShare.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1', 's2'] }, ownerUserId: 'user-1' },
    });
    expect(prisma.chatShareMessageAsset.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.chatShareMessage.deleteMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(prisma.chatShareMessage.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.chatShare.deleteMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(removed).toEqual({ shares: 2, messages: 7, assets: 2 });
  });

  it('touches nothing for an empty id list', async () => {
    const { prisma, repository } = buildRepository();

    expect(await repository.deleteShares('user-1', [])).toEqual({
      shares: 0,
      messages: 0,
      assets: 0,
    });
    expect(await repository.deleteThreads('user-1', [])).toBe(0);
    expect((await repository.deleteMessageBatch('user-1', [], 500)).messages).toBe(0);
    expect(prisma.chatShare.deleteMany).not.toHaveBeenCalled();
    expect(prisma.chatThread.deleteMany).not.toHaveBeenCalled();
    expect(prisma.chatMessage.findMany).not.toHaveBeenCalled();
  });

  it('lists the threads of the user only', async () => {
    const { prisma, repository } = buildRepository();

    expect(await repository.findThreadIds('user-1', 200)).toEqual(['t1', 't2']);
    expect(prisma.chatThread.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' }, take: 200 }),
    );
  });

  it('removes a page of messages with everything hanging off them, scoped to the user threads', async () => {
    const { prisma, repository } = buildRepository();

    const removed = await repository.deleteMessageBatch('user-1', ['t1', 't2'], 500);

    expect(prisma.chatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { threadId: { in: ['t1', 't2'] }, thread: { userId: 'user-1' } },
        take: 500,
      }),
    );
    expect(prisma.messageAttachment.deleteMany).toHaveBeenCalledWith({
      where: { messageId: { in: ['m1', 'm2'] }, message: { thread: { userId: 'user-1' } } },
    });
    expect(prisma.fileDeliveryRecord.deleteMany).toHaveBeenCalledWith({
      where: { messageId: { in: ['m1', 'm2'] }, message: { thread: { userId: 'user-1' } } },
    });
    expect(prisma.chatMessageContextReceipt.deleteMany).toHaveBeenCalledWith({
      where: { messageId: { in: ['m1', 'm2'] }, userId: 'user-1' },
    });
    expect(prisma.turnCharge.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ turnKey: { startsWith: 'm1:' } }, { turnKey: { startsWith: 'm2:' } }] },
    });
    expect(prisma.chatMessage.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['m1', 'm2'] }, thread: { userId: 'user-1' } },
    });
    expect(prisma.messageAttachment.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.chatMessage.deleteMany.mock.invocationCallOrder[0] ?? 0,
    );
    expect(removed).toEqual({
      messages: 2,
      attachments: 3,
      deliveryRecords: 1,
      receipts: 1,
      turnCharges: 2,
    });
  });

  it('reports no messages without deleting anything when the threads are empty', async () => {
    const { prisma, repository } = buildRepository();
    prisma.chatMessage.findMany.mockResolvedValue([]);

    const removed = await repository.deleteMessageBatch('user-1', ['t1'], 500);

    expect(removed.messages).toBe(0);
    expect(prisma.chatMessage.deleteMany).not.toHaveBeenCalled();
    expect(prisma.turnCharge.deleteMany).not.toHaveBeenCalled();
  });

  it('removes the threads, their runs and leftover receipts, always owned by the user', async () => {
    const { prisma, repository } = buildRepository();

    expect(await repository.deleteThreads('user-1', ['t1', 't2'])).toBe(2);

    expect(prisma.backgroundRun.deleteMany).toHaveBeenCalledWith({
      where: { threadId: { in: ['t1', 't2'] }, thread: { userId: 'user-1' } },
    });
    expect(prisma.chatMessageContextReceipt.deleteMany).toHaveBeenCalledWith({
      where: { threadId: { in: ['t1', 't2'] }, userId: 'user-1' },
    });
    expect(prisma.fileDeliveryRecord.deleteMany).toHaveBeenCalledWith({
      where: { threadId: { in: ['t1', 't2'] }, userId: 'user-1' },
    });
    expect(prisma.chatThread.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['t1', 't2'] }, userId: 'user-1' },
    });
  });

  it.each([
    ['receipts', 'chatMessageContextReceipt', 'deleteReceiptBatch'],
    ['delivery records', 'fileDeliveryRecord', 'deleteDeliveryRecordBatch'],
    ['prompt templates', 'promptTemplate', 'deletePromptTemplateBatch'],
  ] as const)(
    'removes leftover %s of the user by id, never by pattern',
    async (_name, model, method) => {
      const { prisma, repository } = buildRepository();

      expect(await repository[method]('user-1', 500)).toBe(1);

      expect(prisma[model].findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1' }, take: 500 }),
      );
      expect(prisma[model].deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [expect.any(String)] }, userId: 'user-1' },
      });
    },
  );

  it('leftover batches delete nothing when nothing is left', async () => {
    const { prisma, repository } = buildRepository();
    prisma.promptTemplate.findMany.mockResolvedValue([]);
    prisma.chatMessageContextReceipt.findMany.mockResolvedValue([]);
    prisma.fileDeliveryRecord.findMany.mockResolvedValue([]);

    expect(await repository.deletePromptTemplateBatch('user-1', 500)).toBe(0);
    expect(await repository.deleteReceiptBatch('user-1', 500)).toBe(0);
    expect(await repository.deleteDeliveryRecordBatch('user-1', 500)).toBe(0);
    expect(prisma.promptTemplate.deleteMany).not.toHaveBeenCalled();
  });

  it('removes the daily counters of the user only', async () => {
    const { prisma, repository } = buildRepository();

    expect(await repository.deleteDailyUsage('user-1')).toBe(4);
    expect(prisma.chatDailyUsage.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
  });

  it('forgets an admin account in the settings registry and keeps the change itself', async () => {
    const { prisma, repository } = buildRepository();

    expect(await repository.forgetSettingsActor('user-1')).toBe(3);
    expect(prisma.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
      where: { actorUserId: 'user-1' },
      data: { actorUserId: null },
    });
    expect(prisma.tunableSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedByUserId: 'user-1' },
      data: { updatedByUserId: null },
    });
  });

  it('lets a database failure through so the broker retries', async () => {
    const { prisma, repository } = buildRepository();
    prisma.chatThread.deleteMany.mockRejectedValue(new Error('deadlock'));

    await expect(repository.deleteThreads('user-1', ['t1'])).rejects.toThrow('deadlock');
  });
});
