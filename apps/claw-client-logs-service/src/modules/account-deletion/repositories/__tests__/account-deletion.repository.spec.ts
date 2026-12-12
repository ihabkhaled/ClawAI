import { AccountDeletionRepository } from '../account-deletion.repository';

function build(rows: unknown[], anonymousDeleted = 0) {
  const query = {
    select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue(rows),
  };
  const model = {
    find: vi.fn().mockReturnValue(query),
    deleteMany: vi.fn().mockResolvedValue({ deletedCount: anonymousDeleted }),
  };
  return { model, repository: new AccountDeletionRepository(model as never) };
}

describe('Client logs AccountDeletionRepository', () => {
  it('reads only the event user logs and deletes them by id with the user id in the filter', async () => {
    const { model, repository } = build([{ _id: 'l1' }, { _id: 'l2' }]);

    await expect(repository.deleteClientLogBatch('user-1', 1000)).resolves.toEqual({
      userLogs: 2,
      sessionLogs: 0,
    });

    expect(model.find).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(model.deleteMany).toHaveBeenCalledTimes(1);
    expect(model.deleteMany).toHaveBeenCalledWith({ _id: { $in: ['l1', 'l2'] }, userId: 'user-1' });
  });

  it('also removes the signed-out logs of the same sessions, never another user logs', async () => {
    const { model, repository } = build(
      [
        { _id: 'l1', sessionId: 's1' },
        { _id: 'l2', sessionId: 's1' },
        { _id: 'l3', sessionId: 's2' },
        { _id: 'l4', sessionId: '' },
      ],
      5,
    );

    await expect(repository.deleteClientLogBatch('user-1', 1000)).resolves.toEqual({
      userLogs: 4,
      sessionLogs: 5,
    });

    expect(model.deleteMany).toHaveBeenNthCalledWith(1, {
      sessionId: { $in: ['s1', 's2'] },
      userId: null,
    });
    expect(model.deleteMany).toHaveBeenNthCalledWith(2, {
      _id: { $in: ['l1', 'l2', 'l3', 'l4'] },
      userId: 'user-1',
    });
  });

  it('removes the session logs before the user logs so a retry still finds the sessions', async () => {
    const { model, repository } = build([{ _id: 'l1', sessionId: 's1' }]);
    model.deleteMany
      .mockResolvedValueOnce({ deletedCount: 0 })
      .mockRejectedValueOnce(new Error('mongo down'));

    await expect(repository.deleteClientLogBatch('user-1', 1000)).rejects.toThrow('mongo down');
    expect(model.deleteMany.mock.calls[0]?.[0]).toMatchObject({ userId: null });
  });

  it('does nothing when the user has no logs left (second run)', async () => {
    const { model, repository } = build([]);

    await expect(repository.deleteClientLogBatch('user-1', 1000)).resolves.toEqual({
      userLogs: 0,
      sessionLogs: 0,
    });
    expect(model.deleteMany).not.toHaveBeenCalled();
  });
});
