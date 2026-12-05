import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WatchdogHttpError } from '../types/http-route.types.js';

const getOrCreateWatchdogSettingsMock = vi.fn();
const updateWatchdogSettingsMock = vi.fn();

vi.mock('../repositories/watchdog-settings.repository.js', () => ({
  getOrCreateWatchdogSettings: getOrCreateWatchdogSettingsMock,
  updateWatchdogSettings: updateWatchdogSettingsMock,
}));

function baseDocument(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    _id: 'watchdog-settings-singleton',
    rowLevelFlaggingEnabled: false,
    autoActionEnabled: false,
    autoActionConfirmedByUserId: null,
    autoActionConfirmedAt: null,
    updatedByUserId: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

describe('watchdog-settings.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getWatchdogSettings returns the view shape with ISO date strings', async () => {
    getOrCreateWatchdogSettingsMock.mockResolvedValue(baseDocument());
    const { getWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    const result = await getWatchdogSettings();

    expect(result.updatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(result.autoActionConfirmedAt).toBeNull();
  });

  it('rejects turning autoActionEnabled on without the confirmation phrase', async () => {
    getOrCreateWatchdogSettingsMock.mockResolvedValue(baseDocument());
    const { patchWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    await expect(
      patchWatchdogSettings({ autoActionEnabled: true }, 'admin-1'),
    ).rejects.toMatchObject({
      status: 400,
      errorCode: 'AUTO_ACTION_CONFIRMATION_REQUIRED',
    });
    expect(updateWatchdogSettingsMock).not.toHaveBeenCalled();
  });

  it('rejects turning autoActionEnabled on with a wrong confirmation phrase', async () => {
    getOrCreateWatchdogSettingsMock.mockResolvedValue(baseDocument());
    const { patchWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    await expect(
      patchWatchdogSettings(
        { autoActionEnabled: true, autoActionConfirmationPhrase: 'nope' },
        'admin-1',
      ),
    ).rejects.toBeInstanceOf(WatchdogHttpError);
  });

  it('turns autoActionEnabled on when the confirmation phrase matches, recording who confirmed', async () => {
    getOrCreateWatchdogSettingsMock.mockResolvedValue(baseDocument());
    updateWatchdogSettingsMock.mockResolvedValue(
      baseDocument({ autoActionEnabled: true, autoActionConfirmedByUserId: 'admin-1' }),
    );
    const { patchWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    await patchWatchdogSettings(
      { autoActionEnabled: true, autoActionConfirmationPhrase: 'ENABLE AUTO ACTION' },
      'admin-1',
    );

    expect(updateWatchdogSettingsMock).toHaveBeenCalledWith(
      expect.objectContaining({ autoActionEnabled: true, autoActionConfirmedByUserId: 'admin-1' }),
      'admin-1',
    );
  });

  it('requires no confirmation phrase to turn autoActionEnabled off, and clears the confirmation audit trail', async () => {
    getOrCreateWatchdogSettingsMock.mockResolvedValue(
      baseDocument({ autoActionEnabled: true, autoActionConfirmedByUserId: 'admin-1' }),
    );
    updateWatchdogSettingsMock.mockResolvedValue(baseDocument({ autoActionEnabled: false }));
    const { patchWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    await patchWatchdogSettings({ autoActionEnabled: false }, 'admin-2');

    expect(updateWatchdogSettingsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        autoActionEnabled: false,
        autoActionConfirmedByUserId: null,
        autoActionConfirmedAt: null,
      }),
      'admin-2',
    );
  });

  it('requires no confirmation phrase when autoActionEnabled is already on and stays on', async () => {
    getOrCreateWatchdogSettingsMock.mockResolvedValue(baseDocument({ autoActionEnabled: true }));
    updateWatchdogSettingsMock.mockResolvedValue(
      baseDocument({ autoActionEnabled: true, rowLevelFlaggingEnabled: true }),
    );
    const { patchWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    await patchWatchdogSettings(
      { autoActionEnabled: true, rowLevelFlaggingEnabled: true },
      'admin-1',
    );

    expect(updateWatchdogSettingsMock).toHaveBeenCalledWith(
      expect.objectContaining({ rowLevelFlaggingEnabled: true, autoActionEnabled: true }),
      'admin-1',
    );
  });

  it('rejects an invalid body before touching the repository', async () => {
    const { patchWatchdogSettings } = await import('../services/watchdog-settings.service.js');

    await expect(
      patchWatchdogSettings({ rowLevelFlaggingEnabled: 'yes' }, 'admin-1'),
    ).rejects.toBeInstanceOf(WatchdogHttpError);
    expect(getOrCreateWatchdogSettingsMock).not.toHaveBeenCalled();
  });
});
