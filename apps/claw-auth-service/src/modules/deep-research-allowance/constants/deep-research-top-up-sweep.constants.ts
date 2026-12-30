// invariant(math): bound by @Interval at boot, so a setting could not be live. The pass is idempotent and what it looks for
// is already at least a quarter of an hour old, so a faster tick changes nothing.
export const DEEP_RESEARCH_TOP_UP_SWEEP_INTERVAL_MS = 300_000;

// invariant(wire): the one Redis key the replicas of auth-service take so only one runs the pass at a time
export const DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_KEY = 'claw:job:deep-research-top-up-sweep';

// invariant(math): above the longest pass (one batch of database calls); the lock is freed when the pass ends
export const DEEP_RESEARCH_TOP_UP_SWEEP_LOCK_TTL_SECONDS = 120;

// invariant(math): rows of one pass, so it ends inside the lock's life; the rest wait for the next pass, nothing is dropped
export const DEEP_RESEARCH_TOP_UP_SWEEP_BATCH = 100;
