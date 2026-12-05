/** Singleton document in `watchdog_settings` — `_id` is always `WATCHDOG_SETTINGS_SINGLETON_ID`. */
export type WatchdogSettingsDocument = {
  _id: string;
  rowLevelFlaggingEnabled: boolean;
  autoActionEnabled: boolean;
  autoActionConfirmedByUserId: string | null;
  autoActionConfirmedAt: Date | null;
  updatedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
};
