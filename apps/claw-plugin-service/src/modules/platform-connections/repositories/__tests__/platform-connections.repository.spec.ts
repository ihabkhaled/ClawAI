import { PlatformConnectionsRepository } from '../platform-connections.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function buildRepository(installExists = true) {
  const prisma = {
    pluginInstall: {
      findFirst: vi.fn().mockResolvedValue(installExists ? { pluginId: 'entry-1' } : null),
      delete: vi.fn().mockResolvedValue({}),
    },
    pluginCatalogEntry: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    pluginChatConsent: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    $transaction: undefined as unknown,
  };
  prisma.$transaction = async (work: (tx: typeof prisma) => Promise<unknown>) => work(prisma);
  return { prisma, repository: new PlatformConnectionsRepository(prismaDouble(prisma)) };
}

describe('PlatformConnectionsRepository.deleteInstall', () => {
  it('removes the install, counts one fewer install and ends the user\'s "this chat" grants for it', async () => {
    const { prisma, repository } = buildRepository();

    const removed = await repository.deleteInstall('user-1', 'install-1');

    expect(removed).toBe(true);
    expect(prisma.pluginInstall.delete).toHaveBeenCalledWith({ where: { id: 'install-1' } });
    // A chat grant has no foreign key to the install (its targetKey is the install id), so it does not cascade.
    expect(prisma.pluginChatConsent.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', targetKey: 'install-1' },
    });
  });

  it("touches nothing when the install is not the caller's", async () => {
    const { prisma, repository } = buildRepository(false);

    const removed = await repository.deleteInstall('user-2', 'install-1');

    expect(removed).toBe(false);
    expect(prisma.pluginInstall.delete).not.toHaveBeenCalled();
    expect(prisma.pluginChatConsent.deleteMany).not.toHaveBeenCalled();
  });
});
