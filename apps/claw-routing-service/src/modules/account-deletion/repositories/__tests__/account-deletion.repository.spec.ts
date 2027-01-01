import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build(decisions: Array<{ id: string; threadId: string }>) {
  const tx = {
    routingDecision: {
      findMany: vi.fn().mockResolvedValue(decisions),
      deleteMany: vi.fn().mockResolvedValue({ count: decisions.length }),
    },
    replayCase: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    routingFeedbackRecord: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    routingOutcomeRecord: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    routerProviderAttempt: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    routingCandidateScore: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    modelCostVersion: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    routerConfiguration: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    routerAdminOverride: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tunableSetting: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    tunableSettingHistory: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
  };
  return { tx, prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('Routing AccountDeletionRepository', () => {
  describe('deleteDecisionBatch', () => {
    it('reads only the event user decisions and removes them with every dependent row', async () => {
      const { tx, repository } = build([
        { id: 'd1', threadId: 't1' },
        { id: 'd2', threadId: 't1' },
        { id: 'd3', threadId: 't2' },
      ]);

      const removed = await repository.deleteDecisionBatch('user-1', 200);

      expect(removed).toBe(3);
      expect(tx.routingDecision.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        select: { id: true, threadId: true },
        orderBy: { id: 'asc' },
        take: 200,
      });
      const dependents = {
        OR: [{ routingDecisionId: { in: ['d1', 'd2', 'd3'] } }, { threadId: { in: ['t1', 't2'] } }],
      };
      expect(tx.replayCase.deleteMany).toHaveBeenCalledWith({
        where: { decisionId: { in: ['d1', 'd2', 'd3'] } },
      });
      expect(tx.routingFeedbackRecord.deleteMany).toHaveBeenCalledWith({ where: dependents });
      expect(tx.routingOutcomeRecord.deleteMany).toHaveBeenCalledWith({ where: dependents });
      expect(tx.routerProviderAttempt.deleteMany).toHaveBeenCalledWith({
        where: { decisionId: { in: ['d1', 'd2', 'd3'] } },
      });
      expect(tx.routingCandidateScore.deleteMany).toHaveBeenCalledWith({
        where: { decisionId: { in: ['d1', 'd2', 'd3'] } },
      });
      expect(tx.routingDecision.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['d1', 'd2', 'd3'] }, userId: 'user-1' },
      });
    });

    it('does nothing when the user has no decisions left (second run)', async () => {
      const { tx, repository } = build([]);

      await expect(repository.deleteDecisionBatch('user-1', 200)).resolves.toBe(0);
      expect(tx.routingDecision.deleteMany).not.toHaveBeenCalled();
      expect(tx.routingFeedbackRecord.deleteMany).not.toHaveBeenCalled();
    });

    it('propagates a database failure so the broker retries', async () => {
      const { tx, repository } = build([{ id: 'd1', threadId: 't1' }]);
      tx.routingOutcomeRecord.deleteMany.mockRejectedValue(new Error('db down'));

      await expect(repository.deleteDecisionBatch('user-1', 200)).rejects.toThrow('db down');
      expect(tx.routingDecision.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('detachUserReferences', () => {
    it('strips only the event user id from shared configuration', async () => {
      const { prisma, repository } = build([]);

      const changed = await repository.detachUserReferences('user-1', 'deleted-user-x');

      expect(prisma.modelCostVersion.updateMany).toHaveBeenCalledWith({
        where: { createdByUserId: 'user-1' },
        data: { createdByUserId: null },
      });
      expect(prisma.routerConfiguration.updateMany).toHaveBeenCalledWith({
        where: { publishedBy: 'user-1' },
        data: { publishedBy: null },
      });
      expect(prisma.routerAdminOverride.updateMany).toHaveBeenCalledWith({
        where: { setBy: 'user-1' },
        data: { setBy: 'deleted-user-x' },
      });
      // A settings author is a person too: the registry keeps the change, not the account.
      expect(prisma.tunableSettingHistory.updateMany).toHaveBeenCalledWith({
        where: { actorUserId: 'user-1' },
        data: { actorUserId: null },
      });
      expect(prisma.tunableSetting.updateMany).toHaveBeenCalledWith({
        where: { updatedByUserId: 'user-1' },
        data: { updatedByUserId: null },
      });
      expect(changed).toBe(6);
    });
  });
});
