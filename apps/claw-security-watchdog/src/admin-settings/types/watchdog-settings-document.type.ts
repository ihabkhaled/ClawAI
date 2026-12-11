/** Singleton document in `watchdog_settings` — `_id` is always `WATCHDOG_SETTINGS_SINGLETON_ID`. */
export type WatchdogSettingsDocument = {
  _id: string;
  rowLevelFlaggingEnabled: boolean;
  /** Set only when an admin saves the switch; absent means the server default applies. */
  rowLevelFlaggingSetAt?: Date | null;
  rowLevelFlaggingSetByUserId?: string | null;
  autoActionEnabled: boolean;
  autoActionConfirmedByUserId: string | null;
  autoActionConfirmedAt: Date | null;
  updatedByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
};
