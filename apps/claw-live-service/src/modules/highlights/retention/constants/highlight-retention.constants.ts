/** Injection token of the volume root; specs point it at a temp directory. */
export const HIGHLIGHT_VOLUME_ROOT = Symbol('HIGHLIGHT_VOLUME_ROOT');

/** Injection token of the sweep lock: Redis in the API roles, in process in the highlight worker. */
export const HIGHLIGHT_SWEEP_LOCK = Symbol('HIGHLIGHT_SWEEP_LOCK');

export const HIGHLIGHT_SWEEP_INTERVAL_MS = 300_000;
export const HIGHLIGHT_SWEEP_LOCK_TTL_MS = 240_000;
/** The source copy goes soon after it is due, which for a finished job is within its results' time. */
export const HIGHLIGHT_WORK_SWEEP_INTERVAL_MS = 60_000;

/**
 * The result wipe (ADR-249): every 30 s, and once when the process starts. The lock is short, so a
 * replica that died holding it delays a wipe by a minute at most.
 */
export const HIGHLIGHT_RESULT_WIPE_INTERVAL_MS = 30_000;
export const HIGHLIGHT_RESULT_WIPE_LOCK_TTL_MS = 60_000;
export const HIGHLIGHT_RESULT_WIPE_LOCK_KEY = 'claw:highlight:sweep:results';
export const HIGHLIGHT_RESULT_WIPE_BATCH = 25;
export const HIGHLIGHT_RESULT_WIPE_MAX_ROUNDS = 40;
export const HIGHLIGHT_ROW_SWEEP_LOCK_KEY = 'claw:highlight:sweep:rows';
export const HIGHLIGHT_WORK_SWEEP_LOCK_KEY = 'claw:highlight:sweep:work';

/** The most rows or jobs one step takes in one pass. */
export const HIGHLIGHT_SWEEP_BATCH = 100;
/** The most job directories one pass looks at, and the size of one database question about them. */
export const HIGHLIGHT_SWEEP_MAX_DIRECTORIES = 5000;
export const HIGHLIGHT_SWEEP_ID_CHUNK = 200;
/** A directory or a leftover partial file younger than this is never touched. */
export const HIGHLIGHT_ORPHAN_MIN_AGE_MS = 60 * 60_000;
/** A DELETING job nobody purged for this long, with a free lease, is purged by the row sweeper. */
export const HIGHLIGHT_STUCK_DELETE_MS = 15 * 60_000;
export const HIGHLIGHT_OAUTH_STATE_GRACE_MS = 60 * 60_000;
export const HIGHLIGHT_QUOTA_DAY_KEEP_MS = 7 * 24 * 60 * 60_000;

/** Account purge: jobs per round, and the most rounds before the event is retried. */
export const HIGHLIGHT_PURGE_BATCH = 50;
export const HIGHLIGHT_PURGE_MAX_ROUNDS = 200;

/** Partial files are looked for at most this deep under a job directory. */
export const HIGHLIGHT_PARTIAL_MAX_DEPTH = 3;
export const HIGHLIGHT_PARTIAL_MAX_ENTRIES = 5000;
export const HIGHLIGHT_PARTIAL_GENERATION_PATTERN = /^\d{1,10}/u;

/** The owner of a metering row kept after its account was deleted: this prefix and a random id. */
export const HIGHLIGHT_DELETED_ACCOUNT_PREFIX = 'deleted:';
