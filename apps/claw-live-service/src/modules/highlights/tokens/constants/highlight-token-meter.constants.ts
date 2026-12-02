/** A hold older than this has no holder: the longest call (and auth's own reclaim) is shorter. */
export const HIGHLIGHT_TOKEN_HOLD_STALE_MS = 15 * 60_000;
/** A row younger than this is never looked at by the sweep: its call is still being made. */
export const HIGHLIGHT_TOKEN_SWEEP_MIN_AGE_MS = 60_000;
export const HIGHLIGHT_TOKEN_SWEEP_INTERVAL_MS = 60_000;
export const HIGHLIGHT_TOKEN_SWEEP_BATCH = 50;
/** A closed hold is kept this long for the record, then deleted. */
export const HIGHLIGHT_TOKEN_HOLD_KEEP_MS = 7 * 24 * 60 * 60_000;
