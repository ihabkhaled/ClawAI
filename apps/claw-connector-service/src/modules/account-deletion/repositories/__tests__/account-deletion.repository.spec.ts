import { AccountDeletionRepository } from '../account-deletion.repository';

function build(created = 1, updated = 2) {
  const updateMany = vi
    .fn()
    .mockResolvedValueOnce({ count: created })
    .mockResolvedValueOnce({ count: updated });
  const prisma = { connectorProviderDefinition: { updateMany } };
  return { updateMany, repository: new AccountDeletionRepository(prisma as never) };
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

  it('propagates a database failure', async () => {
    const { repository, updateMany } = build();
    updateMany.mockReset();
    updateMany.mockRejectedValue(new Error('db down'));

    await expect(repository.detachProviderDefinitionAuthor('user-1')).rejects.toThrow('db down');
  });
});
