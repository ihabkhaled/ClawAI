import { LiveRunStatus } from '../../../generated/prisma';

/** Runs a worker may still be writing to: their data is never deleted from under it. */
export const RUN_STATUSES_IN_USE: LiveRunStatus[] = [
  LiveRunStatus.PENDING,
  LiveRunStatus.ACTIVE,
  LiveRunStatus.DELAYED,
  LiveRunStatus.STOPPING,
];

/** Redis replay list of a run's SSE events (architecture section 9). */
export const REPLAY_KEY_PREFIX = 'claw:live:replay:';

/** Finished runs whose data may be swept once nothing references them. */
export const RUN_STATUSES_FINISHED: LiveRunStatus[] = [
  LiveRunStatus.STOPPED,
  LiveRunStatus.ENDED,
  LiveRunStatus.FAILED,
];

/**
 * The orphan sweep: a history deletion that races a run still STOPPING skips that run, and nothing
 * else would ever revisit it. Every 5 minutes one replica (Redis lock, owner token) tombstones up to
 * ORPHAN_SWEEP_BATCH finished runs that no session and no coverage references.
 */
export const ORPHAN_SWEEP_INTERVAL_MS = 300_000;
export const ORPHAN_SWEEP_BATCH = 20;
export const ORPHAN_SWEEP_LOCK_KEY = 'live:lock:orphan-run-sweep';
export const ORPHAN_SWEEP_LOCK_TTL_MS = 120_000;

/**
 * What an account deletion keeps is metering, never a person: its owner column is replaced by this
 * prefix and a random id made for that deletion (nothing maps it back to the account).
 */
export const DELETED_ACCOUNT_PLACEHOLDER_PREFIX = 'deleted:';

/**
 * Private and summary streams of a deleted account (their scope names the user id) are removed
 * with their runs. At most this many per batch and this many batches per event; whatever is left
 * (a run a worker still uses) is taken by the redelivered event (+1 h, +24 h).
 */
export const OWN_STREAM_BATCH = 100;
export const OWN_STREAM_MAX_BATCHES = 50;

/**
 * Counters keyed by user id and UTC day or hour. They hold a number and expire by themselves
 * (2 days, 1 hour); an account deletion removes the ones that can still exist.
 */
export const USER_KEY_DAYS = 3;
export const USER_KEY_HOURS = 2;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
