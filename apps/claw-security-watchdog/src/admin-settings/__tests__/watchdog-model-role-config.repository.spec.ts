import { beforeEach, describe, expect, it, vi } from 'vitest';

const findOneMock = vi.fn();
const findOneAndUpdateMock = vi.fn();
const deleteOneMock = vi.fn();
const sortMock = vi.fn();
const toArrayMock = vi.fn();
const findMock = vi.fn(() => ({ sort: sortMock }));
const collectionMock = {
  find: findMock,
  findOne: findOneMock,
  findOneAndUpdate: findOneAndUpdateMock,
  deleteOne: deleteOneMock,
};

vi.mock('../../shared/mongo-client.js', () => ({
  getWatchdogModelConfigCollection: vi.fn(async () => collectionMock),
}));

describe('watchdog-model-role-config.repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sortMock.mockReturnValue({ toArray: toArrayMock });
  });

  it('lists all role configs sorted by role', async () => {
    toArrayMock.mockResolvedValue([{ _id: 'triage' }]);
    const { listWatchdogModelRoleConfigs } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    const result = await listWatchdogModelRoleConfigs();

    expect(findMock).toHaveBeenCalledWith({});
    expect(sortMock).toHaveBeenCalledWith({ role: 1 });
    expect(result).toEqual([{ _id: 'triage' }]);
  });

  it('finds a role config by role', async () => {
    findOneMock.mockResolvedValue({ _id: 'triage' });
    const { findWatchdogModelRoleConfigByRole } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    const result = await findWatchdogModelRoleConfigByRole('triage');

    expect(findOneMock).toHaveBeenCalledWith({ _id: 'triage' });
    expect(result).toEqual({ _id: 'triage' });
  });

  it('returns null when a role config does not exist', async () => {
    findOneMock.mockResolvedValue(null);
    const { findWatchdogModelRoleConfigByRole } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    expect(await findWatchdogModelRoleConfigByRole('missing')).toBeNull();
  });

  it('upserts a role config, keyed on role', async () => {
    const primary = { connector: 'OLLAMA_CLOUD', model: 'llama3.1' };
    findOneAndUpdateMock.mockResolvedValue({
      _id: 'triage',
      role: 'triage',
      primary,
      fallbacks: [],
    });
    const { upsertWatchdogModelRoleConfig } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    const result = await upsertWatchdogModelRoleConfig('triage', primary, [], 'user-1');

    expect(findOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: 'triage' },
      expect.objectContaining({
        $set: expect.objectContaining({
          role: 'triage',
          primary,
          fallbacks: [],
          updatedByUserId: 'user-1',
        }),
        $setOnInsert: expect.objectContaining({ _id: 'triage' }),
      }),
      { upsert: true, returnDocument: 'after' },
    );
    expect(result._id).toBe('triage');
  });

  it('throws if the upsert returns no document', async () => {
    findOneAndUpdateMock.mockResolvedValue(null);
    const { upsertWatchdogModelRoleConfig } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    await expect(
      upsertWatchdogModelRoleConfig('triage', { connector: 'X', model: 'Y' }, [], 'user-1'),
    ).rejects.toThrow();
  });

  it('deletes a role config and reports whether anything was deleted', async () => {
    deleteOneMock.mockResolvedValue({ deletedCount: 1 });
    const { deleteWatchdogModelRoleConfig } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    expect(await deleteWatchdogModelRoleConfig('triage')).toBe(true);
    expect(deleteOneMock).toHaveBeenCalledWith({ _id: 'triage' });
  });

  it('reports false when nothing matched the delete', async () => {
    deleteOneMock.mockResolvedValue({ deletedCount: 0 });
    const { deleteWatchdogModelRoleConfig } =
      await import('../repositories/watchdog-model-role-config.repository.js');

    expect(await deleteWatchdogModelRoleConfig('missing')).toBe(false);
  });
});
