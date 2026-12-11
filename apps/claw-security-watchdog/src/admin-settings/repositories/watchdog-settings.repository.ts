import { WATCHDOG_SETTINGS_SINGLETON_ID } from '../constants/watchdog-admin-settings.constants.js';
import { getWatchdogSettingsCollection } from '../../shared/mongo-client.js';
import type { WatchdogSettingsDocument } from '../types/watchdog-settings-document.type.js';

/** Reads/writes the one singleton document in `watchdog_settings` (`_id` fixed). */

function defaultDocument(now: Date): WatchdogSettingsDocument {
  return {
    _id: WATCHDOG_SETTINGS_SINGLETON_ID,
    rowLevelFlaggingEnabled: false,
    autoActionEnabled: false,
    autoActionConfirmedByUserId: null,
    autoActionConfirmedAt: null,
    updatedByUserId: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** The stored document, or null. A plain read: it never creates one. */
export async function findWatchdogSettings(): Promise<WatchdogSettingsDocument | null> {
  const collection = await getWatchdogSettingsCollection<WatchdogSettingsDocument>();
  return collection.findOne({ _id: WATCHDOG_SETTINGS_SINGLETON_ID });
}

export async function getOrCreateWatchdogSettings(): Promise<WatchdogSettingsDocument> {
  const collection = await getWatchdogSettingsCollection<WatchdogSettingsDocument>();
  const now = new Date();
  const result = await collection.findOneAndUpdate(
    { _id: WATCHDOG_SETTINGS_SINGLETON_ID },
    { $setOnInsert: defaultDocument(now) },
    { upsert: true, returnDocument: 'after' },
  );
  if (result === null) {
    throw new Error('watchdog settings singleton upsert returned no document');
  }
  return result;
}

export async function updateWatchdogSettings(
  patch: Partial<
    Pick<
      WatchdogSettingsDocument,
      | 'rowLevelFlaggingEnabled'
      | 'rowLevelFlaggingSetAt'
      | 'rowLevelFlaggingSetByUserId'
      | 'autoActionEnabled'
      | 'autoActionConfirmedByUserId'
      | 'autoActionConfirmedAt'
    >
  >,
  updatedByUserId: string,
): Promise<WatchdogSettingsDocument> {
  const collection = await getWatchdogSettingsCollection<WatchdogSettingsDocument>();
  const now = new Date();
  const result = await collection.findOneAndUpdate(
    { _id: WATCHDOG_SETTINGS_SINGLETON_ID },
    {
      $set: { ...patch, updatedByUserId, updatedAt: now },
      $setOnInsert: { _id: WATCHDOG_SETTINGS_SINGLETON_ID, createdAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  );
  if (result === null) {
    throw new Error('watchdog settings singleton update returned no document');
  }
  return result;
}
