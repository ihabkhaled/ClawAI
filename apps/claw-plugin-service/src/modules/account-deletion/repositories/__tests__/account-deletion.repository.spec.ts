import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function buildRepository(installs: Array<{ pluginId: string }>) {
  const tx = {
    pluginInstall: {
      findMany: vi.fn().mockResolvedValue(installs),
      deleteMany: vi.fn().mockResolvedValue({ count: installs.length }),
    },
    pluginCredential: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    pluginToolConsent: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
    pluginInvocation: { deleteMany: vi.fn().mockResolvedValue({ count: 5 }) },
    pluginCatalogEntry: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    mcpServer: { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) },
    mcpServerCredential: { deleteMany: vi.fn().mockResolvedValue({ count: 3 }) },
    pluginConsentRequest: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    pluginChatConsent: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    pluginConnectRequest: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    pluginRunClaim: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
    pluginOAuthState: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    importedPlugin: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    pluginImportDraft: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    pluginImportAudit: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  };
  return { tx, repository: new AccountDeletionRepository(prismaDouble(prisma)) };
}

describe('AccountDeletionRepository', () => {
  it('deletes credentials, consents, invocations and installs for the user in one transaction', async () => {
    const { tx, repository } = buildRepository([{ pluginId: 'a' }, { pluginId: 'b' }]);

    const counts = await repository.deleteAllForUser('user-1');

    expect(tx.pluginCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.pluginToolConsent.deleteMany).toHaveBeenCalledWith({
      where: { install: { userId: 'user-1' } },
    });
    expect(tx.pluginInvocation.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.pluginInstall.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.mcpServer.deleteMany).toHaveBeenCalledWith({ where: { ownerUserId: 'user-1' } });
    expect(tx.mcpServerCredential.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.pluginConsentRequest.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.pluginChatConsent.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.pluginConnectRequest.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.pluginRunClaim.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.pluginOAuthState.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(counts).toEqual({
      installs: 2,
      credentials: 1,
      consents: 2,
      invocations: 5,
      servers: 3,
    });
  });

  it('only ever filters by the deleted user', async () => {
    const { tx, repository } = buildRepository([]);

    await repository.deleteAllForUser('user-1');

    const wheres = [
      tx.pluginInstall.findMany.mock.calls[0]?.[0].where,
      tx.pluginCredential.deleteMany.mock.calls[0]?.[0].where,
      tx.pluginInvocation.deleteMany.mock.calls[0]?.[0].where,
      tx.pluginInstall.deleteMany.mock.calls[0]?.[0].where,
      tx.mcpServerCredential.deleteMany.mock.calls[0]?.[0].where,
    ];
    expect(wheres).toEqual(Array.from({ length: 5 }, () => ({ userId: 'user-1' })));
    expect(tx.mcpServer.deleteMany.mock.calls[0]?.[0].where).toEqual({ ownerUserId: 'user-1' });
  });

  it('lowers each plugin install count once, never below zero', async () => {
    const { tx, repository } = buildRepository([
      { pluginId: 'a' },
      { pluginId: 'a' },
      { pluginId: 'b' },
    ]);

    await repository.deleteAllForUser('user-1');

    expect(tx.pluginCatalogEntry.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.pluginCatalogEntry.updateMany).toHaveBeenCalledWith({
      where: { id: 'a', installCount: { gt: 0 } },
      data: { installCount: { decrement: 1 } },
    });
  });

  it('finds nothing the second time', async () => {
    const { tx, repository } = buildRepository([]);
    tx.pluginInstall.deleteMany.mockResolvedValue({ count: 0 });
    tx.pluginCredential.deleteMany.mockResolvedValue({ count: 0 });
    tx.pluginToolConsent.deleteMany.mockResolvedValue({ count: 0 });
    tx.pluginInvocation.deleteMany.mockResolvedValue({ count: 0 });
    tx.mcpServer.deleteMany.mockResolvedValue({ count: 0 });

    await expect(repository.deleteAllForUser('user-1')).resolves.toEqual({
      installs: 0,
      credentials: 0,
      consents: 0,
      invocations: 0,
      servers: 0,
    });
    expect(tx.pluginCatalogEntry.updateMany).not.toHaveBeenCalled();
  });
});

describe('AccountDeletionRepository batches and admin references', () => {
  it('deletes the invocation audit in bounded batches of that user only', async () => {
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([{ id: 'i1' }, { id: 'i2' }])
      .mockResolvedValueOnce([{ id: 'i3' }])
      .mockResolvedValueOnce([]);
    const deleteMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 2 })
      .mockResolvedValueOnce({ count: 1 });
    const repository = new AccountDeletionRepository(
      prismaDouble({ pluginInvocation: { findMany, deleteMany } }),
    );
    await expect(repository.deleteInvocationsInBatches('user-1', 2, 10)).resolves.toEqual({
      removed: 3,
      complete: true,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { id: true },
      take: 2,
    });
    expect(deleteMany).toHaveBeenNthCalledWith(1, {
      where: { userId: 'user-1', id: { in: ['i1', 'i2'] } },
    });
  });

  it('reports incomplete when the cap is reached with rows left, and removes nothing when there are none', async () => {
    const full = new AccountDeletionRepository(
      prismaDouble({
        pluginInvocation: {
          findMany: vi.fn().mockResolvedValue([{ id: 'x' }]),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
      }),
    );
    await expect(full.deleteInvocationsInBatches('user-1', 1, 3)).resolves.toEqual({
      removed: 3,
      complete: false,
    });
    const deleteMany = vi.fn();
    const empty = new AccountDeletionRepository(
      prismaDouble({
        pluginInvocation: { findMany: vi.fn().mockResolvedValue([]), deleteMany },
      }),
    );
    await expect(empty.deleteInvocationsInBatches('user-1', 1, 3)).resolves.toEqual({
      removed: 0,
      complete: true,
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('names a deleted administrator nowhere, touching only rows that carry that id', async () => {
    const tables = {
      pluginAdminAudit: { updateMany: vi.fn() },
      pluginHostRule: { updateMany: vi.fn() },
      mcpServer: { updateMany: vi.fn() },
      pluginSetting: { updateMany: vi.fn() },
    };
    const repository = new AccountDeletionRepository(prismaDouble(tables));
    await repository.anonymiseAdminReferences('user-1', 'deleted:abc');
    expect(tables.pluginAdminAudit.updateMany).toHaveBeenCalledWith({
      where: { actorId: 'user-1' },
      data: { actorId: 'deleted:abc' },
    });
    expect(tables.pluginHostRule.updateMany).toHaveBeenCalledWith({
      where: { createdBy: 'user-1' },
      data: { createdBy: 'deleted:abc' },
    });
    expect(tables.mcpServer.updateMany).toHaveBeenCalledWith({
      where: { decidedBy: 'user-1' },
      data: { decidedBy: null },
    });
    expect(tables.pluginSetting.updateMany).toHaveBeenCalledWith({
      where: { updatedBy: 'user-1' },
      data: { updatedBy: null },
    });
  });

  it('lets a database failure propagate', async () => {
    const repository = new AccountDeletionRepository(
      prismaDouble({
        pluginAdminAudit: { updateMany: vi.fn().mockRejectedValue(new Error('db down')) },
        pluginHostRule: { updateMany: vi.fn() },
        mcpServer: { updateMany: vi.fn() },
        pluginSetting: { updateMany: vi.fn() },
      }),
    );
    await expect(repository.anonymiseAdminReferences('user-1', 'deleted:abc')).rejects.toThrow(
      'db down',
    );
  });
});
