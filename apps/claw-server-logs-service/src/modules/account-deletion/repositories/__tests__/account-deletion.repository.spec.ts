import { AccountDeletionRepository } from '../account-deletion.repository';

function build(rows: unknown[]) {
  const query = {
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(rows),
  };
  const model = {
    find: vi.fn().mockReturnValue(query),
    updateMany: vi.fn().mockResolvedValue({}),
  };
  return { model, repository: new AccountDeletionRepository(model as never) };
}

describe('Server logs AccountDeletionRepository', () => {
  it('unsets only the user id on the event user lines and keeps the lines', async () => {
    const { model, repository } = build([{ _id: 'l1' }, { _id: 'l2' }]);

    await expect(repository.stripUserIdBatch('user-1', 1000)).resolves.toBe(2);

    expect(model.find).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(model.updateMany).toHaveBeenCalledWith(
      { _id: { $in: ['l1', 'l2'] }, userId: 'user-1' },
      { $unset: { userId: '' } },
    );
  });

  it('does nothing when no line carries the user id (second run)', async () => {
    const { model, repository } = build([]);

    await expect(repository.stripUserIdBatch('user-1', 1000)).resolves.toBe(0);
    expect(model.updateMany).not.toHaveBeenCalled();
  });

  it('propagates a database failure', async () => {
    const { model, repository } = build([{ _id: 'l1' }]);
    model.updateMany.mockRejectedValue(new Error('mongo down'));

    await expect(repository.stripUserIdBatch('user-1', 1000)).rejects.toThrow('mongo down');
  });
});
