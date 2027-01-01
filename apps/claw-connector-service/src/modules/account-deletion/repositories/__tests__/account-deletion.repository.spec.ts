import { AccountDeletionRepository } from '../account-deletion.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build(created = 1, updated = 2) {
  const updateMany = vi
    .fn()
    .mockResolvedValueOnce({ count: created })
    .mockResolvedValueOnce({ count: updated });
  const history = vi.fn().mockResolvedValue({ count: 0 });
  const setting = vi.fn().mockResolvedValue({ count: 0 });
  const prisma = {
    connectorProviderDefinition: { updateMany },
    tunableSettingHistory: { updateMany: history },
    tunableSetting: { updateMany: setting },
  };
  return {
    updateMany,
    history,
    setting,
    repository: new AccountDeletionRepository(prismaDouble(prisma)),
  };
}

describe('Connector AccountDeletionRepository', () => {
  it('nulls the creator and the last editor, filtered by the event user only', async () => {
    const { repository, updateMany } = build();

    await expect(repository.detachProviderDefinitionAuthor('user-1')).resolves.toBe(3);

    expect(updateMany).toHaveBeenNthCalledWith(1, {
      where: { createdBy: 'user-1' },
      data: { createdBy: null },
    });
    expect(updateMany).toHaveBeenNthCalledWith(2, {
      where: { updatedBy: 'user-1' },
      data: { updatedBy: null },
    });
  });

  it('changes nothing when the user is no longer named (second run)', async () => {
    const { repository } = build(0, 0);

    await expect(repository.detachProviderDefinitionAuthor('user-1')).resolves.toBe(0);
  });

  it('takes the deleted admin off the settings and their history', async () => {
    const { repository, history, setting } = build();

    await repository.detachProviderDefinitionAuthor('user-1');

    expect(history).toHaveBeenCalledWith({
      where: { actorUserId: 'user-1' },
      data: { actorUserId: null },
    });
    expect(setting).toHaveBeenCalledWith({
      where: { updatedByUserId: 'user-1' },
      data: { updatedByUserId: null },
    });
  });

  it('propagates a database failure', async () => {
    const { repository, updateMany } = build();
    updateMany.mockReset();
    updateMany.mockRejectedValue(new Error('db down'));

    await expect(repository.detachProviderDefinitionAuthor('user-1')).rejects.toThrow('db down');
  });
});
