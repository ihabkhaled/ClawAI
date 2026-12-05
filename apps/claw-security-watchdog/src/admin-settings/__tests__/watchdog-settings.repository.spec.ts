import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WATCHDOG_SETTINGS_SINGLETON_ID } from '../constants/watchdog-admin-settings.constants.js';

const findOneAndUpdateMock = vi.fn();
const collectionMock = { findOneAndUpdate: findOneAndUpdateMock };

vi.mock('../../shared/mongo-client.js', () => ({
  getWatchdogSettingsCollection: vi.fn(async () => collectionMock),
}));

describe('watchdog-settings.repository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getOrCreateWatchdogSettings upserts the singleton with defaults on insert', async () => {
    findOneAndUpdateMock.mockResolvedValue({
      _id: WATCHDOG_SETTINGS_SINGLETON_ID,
      rowLevelFlaggingEnabled: false,
      autoActionEnabled: false,
    });
    const { getOrCreateWatchdogSettings } =
      await import('../repositories/watchdog-settings.repository.js');

    const result = await getOrCreateWatchdogSettings();

    expect(findOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: WATCHDOG_SETTINGS_SINGLETON_ID },
      expect.objectContaining({
        $setOnInsert: expect.objectContaining({
          _id: WATCHDOG_SETTINGS_SINGLETON_ID,
          rowLevelFlaggingEnabled: false,
          autoActionEnabled: false,
        }),
      }),
      { upsert: true, returnDocument: 'after' },
    );
    expect(result._id).toBe(WATCHDOG_SETTINGS_SINGLETON_ID);
  });

  it('getOrCreateWatchdogSettings throws if the upsert returns no document', async () => {
    findOneAndUpdateMock.mockResolvedValue(null);
    const { getOrCreateWatchdogSettings } =
      await import('../repositories/watchdog-settings.repository.js');

    await expect(getOrCreateWatchdogSettings()).rejects.toThrow();
  });

  it('updateWatchdogSettings applies the patch and records the updater', async () => {
    findOneAndUpdateMock.mockResolvedValue({
      _id: WATCHDOG_SETTINGS_SINGLETON_ID,
      rowLevelFlaggingEnabled: true,
    });
    const { updateWatchdogSettings } =
      await import('../repositories/watchdog-settings.repository.js');

    const result = await updateWatchdogSettings({ rowLevelFlaggingEnabled: true }, 'admin-1');

    expect(findOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: WATCHDOG_SETTINGS_SINGLETON_ID },
      expect.objectContaining({
        $set: expect.objectContaining({
          rowLevelFlaggingEnabled: true,
          updatedByUserId: 'admin-1',
        }),
      }),
      { upsert: true, returnDocument: 'after' },
    );
    expect(result.rowLevelFlaggingEnabled).toBe(true);
  });

  it('updateWatchdogSettings throws if the update returns no document', async () => {
    findOneAndUpdateMock.mockResolvedValue(null);
    const { updateWatchdogSettings } =
      await import('../repositories/watchdog-settings.repository.js');

    await expect(updateWatchdogSettings({}, 'admin-1')).rejects.toThrow();
  });
});
