/** The two admin-flippable toggles this module persists, plus their audit trail. */
export interface WatchdogSettingsView {
  /** Postgres watcher's admin flag: row-level flagging (metadata-only is the default; this turns on row-level detail). The Postgres watcher reads it within 30 seconds (`services/row-level-flagging.service.ts`). */
  rowLevelFlaggingEnabled: boolean;
  /**
   * Auto-action pathway master switch. OFF by default. Turning this ON lets
   * the watchdog act on the live system without a human confirming each
   * action first — a real production-risk decision, never a casual toggle.
   */
  autoActionEnabled: boolean;
  autoActionConfirmedByUserId: string | null;
  autoActionConfirmedAt: string | null;
  updatedByUserId: string | null;
  updatedAt: string | null;
}

/** `GET /api/admin/watchdog/row-flagging`. */
export interface WatchdogRowLevelFlaggingView {
  /** What the watcher is doing: the saved switch, or the server default when never saved. */
  enabled: boolean;
  /** Null until an admin saves the switch. */
  updatedAt: string | null;
  updatedByUserId: string | null;
}

export interface WatchdogSettingsUpdate {
  rowLevelFlaggingEnabled?: boolean;
  autoActionEnabled?: boolean;
  /** Required and must match WATCHDOG_AUTO_ACTION_CONFIRMATION_PHRASE when flipping autoActionEnabled false -> true. */
  autoActionConfirmationPhrase?: string;
}

export interface WatchdogHeartbeatInfo {
  /** Absolute URL of the heartbeat endpoint, built from the live request. */
  heartbeatUrl: string;
  /** Plain-text, copyable setup steps for UptimeRobot / cron-job.org. */
  setupInstructions: string[];
}
