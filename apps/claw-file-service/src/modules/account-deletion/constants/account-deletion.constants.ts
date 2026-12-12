// Deleting an account removes its files (ADR-266). Bounds of the purge.

/** How often the due deletions are looked at. */
export const ACCOUNT_PURGE_INTERVAL_MS = 60_000;
/** Accounts one pass takes. */
export const ACCOUNT_PURGE_ACCOUNTS_PER_PASS = 5;
/** Files read at a time, and how many such batches one pass removes for one account. */
export const ACCOUNT_PURGE_FILE_BATCH_SIZE = 100;
export const ACCOUNT_PURGE_MAX_FILE_BATCHES = 20;
/** Published pages removed per pass and account. */
export const ACCOUNT_PURGE_ARTIFACT_BATCH_SIZE = 500;
/**
 * A deletion is looked at again this long after it arrived before it is closed: a request that still
 * holds a live access token can stage upload chunks for a few minutes (no row can be made).
 */
export const ACCOUNT_PURGE_SETTLE_MS = 60 * 60 * 1000;
/** Under FILE_STORAGE_PATH: deletions waiting for the database to take them. */
export const PENDING_DELETION_DIR = '.pending-deletions';
/** How long auth-service gets to say whether an account is gone. */
export const ACCOUNT_STANDING_TIMEOUT_MS = 5_000;
/** A failed removal is retried for ever, waiting longer each time up to the cap. */
export const ACCOUNT_PURGE_RETRY_BASE_MS = 60_000;
export const ACCOUNT_PURGE_RETRY_MAX_MS = 60 * 60 * 1000;

// Owners whose account is gone but whose files stayed (deleted before ADR-266, or an event lost).
/** How often a batch of owners is checked against auth-service. */
export const ORPHAN_OWNER_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
/** Owners asked about per pass; the walk continues where it stopped, so every owner is reached. */
export const ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS = 20;
/** The event id of a deletion this sweep recorded (the purge confirms it with auth again). */
export const ORPHAN_OWNER_EVENT_ID_PREFIX = 'orphan-sweep:';
