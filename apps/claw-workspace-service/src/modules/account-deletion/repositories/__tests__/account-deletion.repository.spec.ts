import { ACCOUNT_DELETION_BATCH_SIZE } from '../../constants/account-deletion.constants';
import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const DELETE_MODELS = [
  'webhookDelivery',
  'workspaceEvent',
  'workspaceConnectorGrant',
  'workspaceConnectorGrantAuditLog',
  'workspaceObject',
  'workspaceAction',
  'workspaceSyncRun',
  'workspaceHealthEvent',
  'workspaceConnector',
  'workspaceChainRun',
  'workspaceChain',
  'aiActionApprovalQueue',
  'suggestionDeduplication',
  'implPromptHandoff',
  'digestSnapshot',
  'userDigestPreference',
  'userAutomationPreference',
  'userEmailSignature',
  'userEmailTemplate',
  'fileDeliveryReceipt',
] as const;
const UPDATE_MODELS = [
  'aiActionPolicy',
  'suggestionTriggerRule',
  'workspaceAction',
  'workspaceProviderAppConfig',
  'workspaceConnectorGrant',
  'workspaceConnectorGrantAuditLog',
] as const;

function buildPrisma() {
  const prisma: Record<string, Record<string, ReturnType<typeof vi.fn>>> = {};
  for (const model of [...DELETE_MODELS, ...UPDATE_MODELS]) {
    prisma[model] ??= {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    };
  }
  return prisma;
}

function build() {
  const prisma = buildPrisma();
  return { prisma, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

function rows(count: number, prefix: string) {
  return Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${String(index)}` }));
}

describe('AccountDeletionRepository', () => {
  describe('findConnectorBatch', () => {
    it('reads only the event user connectors', async () => {
      const { prisma, repository } = build();

      await repository.findConnectorBatch('user-1', 25);

      expect(prisma['workspaceConnector']?.['findMany']).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        select: { id: true, provider: true, encryptedTokens: true },
        orderBy: { id: 'asc' },
        take: 25,
      });
    });
  });

  describe('purgeConnectors', () => {
    it('removes no-FK rows and cascading children by connector id, then the connectors of the user', async () => {
      const { prisma, repository } = build();
      prisma['workspaceObject']?.['findMany']?.mockResolvedValueOnce(rows(2, 'o'));
      prisma['workspaceObject']?.['deleteMany']?.mockResolvedValueOnce({ count: 2 });
      prisma['workspaceConnector']?.['deleteMany']?.mockResolvedValueOnce({ count: 2 });

      const removed = await repository.purgeConnectors('user-1', ['c1', 'c2']);

      const byConnector = { connectorId: { in: ['c1', 'c2'] } };
      for (const model of [
        'webhookDelivery',
        'workspaceEvent',
        'workspaceObject',
        'workspaceAction',
        'workspaceSyncRun',
        'workspaceHealthEvent',
      ]) {
        expect(prisma[model]?.['findMany']).toHaveBeenCalledWith({
          where: byConnector,
          select: { id: true },
          take: ACCOUNT_DELETION_BATCH_SIZE,
        });
      }
      expect(prisma['workspaceObject']?.['deleteMany']).toHaveBeenCalledWith({
        where: { id: { in: ['o-0', 'o-1'] }, ...byConnector },
      });
      expect(prisma['workspaceConnectorGrant']?.['deleteMany']).toHaveBeenCalledWith({
        where: byConnector,
      });
      expect(prisma['workspaceConnectorGrantAuditLog']?.['deleteMany']).toHaveBeenCalledWith({
        where: byConnector,
      });
      expect(prisma['workspaceConnector']?.['deleteMany']).toHaveBeenCalledWith({
        where: { id: { in: ['c1', 'c2'] }, userId: 'user-1' },
      });
      expect(removed).toEqual({ removed: 4, complete: true });
    });

    it('deletes the connectors last so a failed run can find them again', async () => {
      const { prisma, repository } = build();
      prisma['workspaceHealthEvent']?.['findMany']?.mockRejectedValueOnce(new Error('db down'));

      await expect(repository.purgeConnectors('user-1', ['c1'])).rejects.toThrow('db down');
      expect(prisma['workspaceConnector']?.['deleteMany']).not.toHaveBeenCalled();
    });
  });

  describe('purgeUserRows', () => {
    it('filters every query by the event user id and nothing else', async () => {
      const { prisma, repository } = build();
      for (const model of [
        'workspaceChainRun',
        'workspaceChain',
        'aiActionApprovalQueue',
        'workspaceAction',
        'workspaceObject',
        'suggestionDeduplication',
        'implPromptHandoff',
        'digestSnapshot',
      ]) {
        prisma[model]?.['findMany']?.mockResolvedValueOnce(rows(1, model));
        prisma[model]?.['deleteMany']?.mockResolvedValueOnce({ count: 1 });
      }

      const removed = await repository.purgeUserRows('user-1');

      for (const model of [
        'workspaceChainRun',
        'workspaceChain',
        'aiActionApprovalQueue',
        'workspaceAction',
        'workspaceObject',
        'suggestionDeduplication',
        'implPromptHandoff',
        'digestSnapshot',
      ]) {
        expect(prisma[model]?.['findMany']).toHaveBeenCalledWith({
          where: { userId: 'user-1' },
          select: { id: true },
          take: ACCOUNT_DELETION_BATCH_SIZE,
        });
        expect(prisma[model]?.['deleteMany']).toHaveBeenCalledWith({
          where: { id: { in: [`${model}-0`] }, userId: 'user-1' },
        });
      }
      for (const model of [
        'userDigestPreference',
        'userAutomationPreference',
        'userEmailSignature',
        'userEmailTemplate',
        'fileDeliveryReceipt',
        'workspaceConnectorGrant',
      ]) {
        expect(prisma[model]?.['deleteMany']).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
      }
      expect(prisma['workspaceConnectorGrantAuditLog']?.['deleteMany']).toHaveBeenCalledWith({
        where: { granteeUserId: 'user-1' },
      });
      expect(removed).toEqual({ removed: 8, complete: true });
    });

    it('pages through a large account in bounded batches', async () => {
      const { prisma, repository } = build();
      prisma['workspaceObject']?.['findMany']
        ?.mockResolvedValueOnce(rows(ACCOUNT_DELETION_BATCH_SIZE, 'a'))
        ?.mockResolvedValueOnce(rows(3, 'b'));
      prisma['workspaceObject']?.['deleteMany']
        ?.mockResolvedValueOnce({ count: ACCOUNT_DELETION_BATCH_SIZE })
        ?.mockResolvedValueOnce({ count: 3 });

      const removed = await repository.purgeUserRows('user-1');

      expect(prisma['workspaceObject']?.['findMany']).toHaveBeenCalledTimes(2);
      expect(prisma['workspaceObject']?.['deleteMany']).toHaveBeenCalledTimes(2);
      expect(removed).toEqual({ removed: ACCOUNT_DELETION_BATCH_SIZE + 3, complete: true });
    });

    it('reports incomplete instead of looping forever when the batch limit is hit', async () => {
      const { prisma, repository } = build();
      prisma['workspaceObject']?.['findMany']?.mockResolvedValue(
        rows(ACCOUNT_DELETION_BATCH_SIZE, 'x'),
      );
      prisma['workspaceObject']?.['deleteMany']?.mockResolvedValue({ count: 0 });

      await expect(repository.purgeUserRows('user-1')).resolves.toMatchObject({ complete: false });
    });

    it('keeps the connectors when a child drain did not finish', async () => {
      const { prisma, repository } = build();
      prisma['workspaceHealthEvent']?.['findMany']?.mockResolvedValue(
        rows(ACCOUNT_DELETION_BATCH_SIZE, 'h'),
      );

      await expect(repository.purgeConnectors('user-1', ['c1'])).resolves.toMatchObject({
        complete: false,
      });
      expect(prisma['workspaceConnector']?.['deleteMany']).not.toHaveBeenCalled();
    });

    it('removes nothing the second time and still succeeds', async () => {
      const { prisma, repository } = build();

      const empty = { removed: 0, complete: true };
      await expect(repository.purgeUserRows('user-1')).resolves.toEqual(empty);
      await expect(repository.purgeUserRows('user-1')).resolves.toEqual(empty);
      expect(prisma['workspaceObject']?.['deleteMany']).not.toHaveBeenCalled();
    });

    it('propagates a database failure', async () => {
      const { prisma, repository } = build();
      prisma['aiActionApprovalQueue']?.['findMany']?.mockRejectedValue(new Error('db down'));

      await expect(repository.purgeUserRows('user-1')).rejects.toThrow('db down');
    });
  });

  describe('detachUserReferences', () => {
    it('nulls or replaces only the event user id on rows that stay', async () => {
      const { prisma, repository } = build();
      for (const model of UPDATE_MODELS) {
        prisma[model]?.['updateMany']?.mockResolvedValue({ count: 1 });
      }

      const changed = await repository.detachUserReferences('user-1', 'deleted-user-x');

      expect(prisma['aiActionPolicy']?.['updateMany']).toHaveBeenCalledWith({
        where: { createdBy: 'user-1' },
        data: { createdBy: null },
      });
      expect(prisma['suggestionTriggerRule']?.['updateMany']).toHaveBeenCalledWith({
        where: { createdBy: 'user-1' },
        data: { createdBy: null },
      });
      expect(prisma['workspaceAction']?.['updateMany']).toHaveBeenCalledWith({
        where: { reviewedBy: 'user-1' },
        data: { reviewedBy: null },
      });
      expect(prisma['workspaceProviderAppConfig']?.['updateMany']).toHaveBeenCalledWith({
        where: { createdBy: 'user-1' },
        data: { createdBy: 'deleted-user-x' },
      });
      expect(prisma['workspaceConnectorGrant']?.['updateMany']).toHaveBeenCalledWith({
        where: { grantedBy: 'user-1' },
        data: { grantedBy: 'deleted-user-x' },
      });
      expect(prisma['workspaceConnectorGrantAuditLog']?.['updateMany']).toHaveBeenCalledWith({
        where: { revokedBy: 'user-1' },
        data: { revokedBy: 'deleted-user-x' },
      });
      expect(changed).toBe(7);
    });

    it('changes nothing the second time', async () => {
      const { repository } = build();

      await expect(repository.detachUserReferences('user-1', 'deleted-user-y')).resolves.toBe(0);
    });
  });
});
