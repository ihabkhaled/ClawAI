/** Temporary ranks while clips swap places; real ranks are small and not negative. */
export const HIGHLIGHT_RANK_PARKING_OFFSET = 1_000_000;

/** The finished-event outbox: how often it looks, how much it takes and how long it keeps trying. */
export const HIGHLIGHT_OUTBOX_INTERVAL_MS = 10_000;
export const HIGHLIGHT_OUTBOX_BATCH = 20;
export const HIGHLIGHT_OUTBOX_RETRY_MS = 60_000;
export const HIGHLIGHT_OUTBOX_GIVE_UP_MS = 24 * 60 * 60_000;
export const HIGHLIGHT_OUTBOX_LOCK_KEY = 'claw:highlight:outbox:lock';
export const HIGHLIGHT_OUTBOX_LOCK_TTL_MS = 60_000;

export const HIGHLIGHT_JOB_LINK_PREFIX = '/highlights/';
export const HIGHLIGHT_NOTIFICATION_KEY_PREFIX = 'hl:';
export const HIGHLIGHT_NOTIFICATION_KEY_SUFFIX = ':finished';

/** The code a FAILED job carries when its column is empty; still a SYSTEM-side failure. */
// invariant(wire): a label on the failure event, never a setting.
export const HIGHLIGHT_UNKNOWN_FAILURE_CODE = 'UNKNOWN';
