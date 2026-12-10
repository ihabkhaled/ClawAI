export const TRIAGE_COLLECTION = 'watchdog_alert_triage';
export const SUPPRESSIONS_COLLECTION = 'watchdog_suppressions';
/** Append-only: who changed what, and when. */
export const TRIAGE_AUDIT_COLLECTION = 'watchdog_triage_audit';

export const RESOLUTIONS = ['false-positive', 'handled'] as const;

export const NOTE_MAX_LENGTH = 1_000;
export const REASON_MAX_LENGTH = 500;
export const SOURCE_MAX_LENGTH = 200;
export const PATH_PREFIX_MAX_LENGTH = 200;
export const SNOOZE_MIN_MINUTES = 15;
export const SNOOZE_MAX_MINUTES = 10_080;
export const SUPPRESSION_MAX_DAYS = 90;
export const BULK_ACK_MAX_IDS = 200;
/** Room for a full bulk acknowledge, and nothing much bigger. */
export const MAX_BODY_BYTES = 16 * 1024;

/** The newest notes kept per alert. */
export const NOTES_PER_ALERT_CAP = 100;
/** Rules that can be active at once; every alert is checked against all of them. */
export const ACTIVE_SUPPRESSIONS_CAP = 200;
export const SUPPRESSIONS_LIST_CAP = 500;
export const FALSE_POSITIVE_SCAN_CAP = 5_000;
export const FALSE_POSITIVE_ROWS_CAP = 200;

export const SUPPRESSION_CACHE_MS = 15_000;
