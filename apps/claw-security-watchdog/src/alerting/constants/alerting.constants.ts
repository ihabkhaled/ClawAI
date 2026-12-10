/**
 * Findings are read through `getWatchdogFindingsCollection()` /
 * `WATCHDOG_FINDINGS_COLLECTION` in `src/shared/mongo-client.ts` — never redeclared here. This
 * module owns a collection of its own instead (`WATCHDOG_ALERTS_OWN_COLLECTION` below),
 * reached through `getDatabase()` from the same shared file, because `mongo-client.ts` only
 * exposes the three collections the skeleton already named.
 */

/** `recommendedAction` values that ever reach the alerting pipeline. 'none' never does. */
export const WATCHDOG_ALERT_QUALIFYING_ACTIONS = ['alert', 'auto-act'] as const;

/**
 * A finding below this confidence (and not 'auto-act') is LOW severity and goes into the
 * periodic digest instead of its own email. 'auto-act' is always HIGH regardless of confidence:
 * it is the AI recommending the platform act on its own, which an admin must see immediately,
 * not in the next digest window.
 */
export const WATCHDOG_ALERT_HIGH_CONFIDENCE_THRESHOLD = 0.75;

/** Default digest cadence when `WATCHDOG_ALERT_DIGEST_INTERVAL_MS` is unset or invalid. */
export const WATCHDOG_ALERT_DIGEST_INTERVAL_MS_DEFAULT = 24 * 60 * 60 * 1000; // 1 day

/** At most this many low-severity alerts are swept into one digest email/run. */
export const WATCHDOG_ALERT_DIGEST_MAX_BATCH_SIZE = 2_000;

/** Short-interval poll fallback when the Mongo deployment cannot run a change stream
 *  (e.g. a standalone instance with no replica set). */
export const WATCHDOG_FINDINGS_POLL_INTERVAL_MS = 5_000;
export const WATCHDOG_FINDINGS_POLL_BATCH_SIZE = 100;

/**
 * At most this many immediate alert messages per hour. An anonymous client can create a new high
 * alert with every varied URL, so the rest go into one summary message an hour.
 */
export const WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR = 20;
export const WATCHDOG_HOUR_MS = 60 * 60 * 1000;
/** How often high alerts still pending (a failed claim, a restart, over budget) are picked up. */
export const WATCHDOG_PENDING_SWEEP_INTERVAL_MS = 60_000;
export const WATCHDOG_PENDING_SWEEP_BATCH_SIZE = 100;
/** Alerts written out in the over-budget summary; the rest are counted. */
export const WATCHDOG_SUMMARY_LISTED_MAX = 20;

/** Admin dashboard path the emails link to. */
export const WATCHDOG_DASHBOARD_ALERTS_PATH = '/admin/security/watchdog/alerts';

/** Default port the alerting HTTP surface listens on (internal docker network only — see
 *  README.md "No port is published to the host or the public network"). */
export const WATCHDOG_ALERTING_HTTP_PORT_DEFAULT = 4100;

/** Mongo collection this module owns: one row per finding whose `recommendedAction` qualified. */
export const WATCHDOG_ALERTS_OWN_COLLECTION = 'watchdog_alerts';

export const WATCHDOG_ALERT_STATUS_PENDING = 'pending';
export const WATCHDOG_ALERT_STATUS_EMAILED = 'emailed';
export const WATCHDOG_ALERT_STATUS_DIGESTING = 'digesting';
export const WATCHDOG_ALERT_STATUS_DIGESTED = 'digested';
export const WATCHDOG_ALERT_STATUS_STORED = 'stored';
export const WATCHDOG_ALERT_STATUS_EMAIL_FAILED = 'email-failed';

/** Mongo duplicate-key error code — used to tell "already recorded" apart from a real failure. */
export const MONGO_DUPLICATE_KEY_ERROR_CODE = 11_000;

/** Event severities that become alerts. 'info' never does. */
export const WATCHDOG_ALERT_EVENT_SEVERITIES = ['suspicious', 'confirmed-threat'] as const;
export const WATCHDOG_ALERT_EVENT_FINDING_ID_PREFIX = 'event-key:';
/** rawEvidence.kind values a watcher declares for a gap in its own inputs, not an attack. Silencing is never one. */
export const WATCHDOG_MONITORING_GAP_KINDS = [
  'monitoring-gap',
  'config-source-unavailable',
] as const;
export const WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS = 6 * 60 * 60 * 1000;
export const WATCHDOG_MONITORING_GAP_RESOLVED_REASON = 'not-seen-for-6h';
export const WATCHDOG_ALERT_SWEEP_INTERVAL_MS = 10 * 60 * 1000;
export const WATCHDOG_SYSTEM_USER_ID = 'system';
/** Events older than this many days are ignored on the startup backlog pass. */
export const WATCHDOG_ALERT_BACKLOG_RETENTION_DAYS_DEFAULT = 90;
