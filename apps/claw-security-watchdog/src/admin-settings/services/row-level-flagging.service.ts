// Row-level flagging as the dashboard and the Postgres watcher see it. Once an admin has saved the
// switch, the saved value wins; until then the server's environment variable is the default.
import { WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED } from '../../shared/feature-flags.js';
import { findWatchdogSettings } from '../repositories/watchdog-settings.repository.js';
import type { WatchdogRowLevelFlaggingView } from '../types/watchdog-settings.types.js';
import { patchWatchdogSettings } from './watchdog-settings.service.js';

/** The saved switch, or null when no admin has ever set it. Never creates the document. */
export async function readSavedRowLevelFlagging(): Promise<boolean | null> {
  const document = await findWatchdogSettings();
  if (document?.rowLevelFlaggingSetAt === undefined || document.rowLevelFlaggingSetAt === null) {
    return null;
  }
  return document.rowLevelFlaggingEnabled === true;
}

export async function getRowLevelFlagging(): Promise<WatchdogRowLevelFlaggingView> {
  const document = await findWatchdogSettings();
  const setAt = document?.rowLevelFlaggingSetAt ?? null;
  return {
    enabled:
      setAt === null
        ? WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED
        : document?.rowLevelFlaggingEnabled === true,
    updatedAt: setAt?.toISOString() ?? null,
    updatedByUserId: document?.rowLevelFlaggingSetByUserId ?? null,
  };
}

export async function setRowLevelFlagging(
  enabled: boolean,
  userId: string,
): Promise<WatchdogRowLevelFlaggingView> {
  await patchWatchdogSettings({ rowLevelFlaggingEnabled: enabled }, userId);
  return getRowLevelFlagging();
}
