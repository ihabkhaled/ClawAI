// invariant(math): how far before a turn's first file slot its model calls are looked for. A try is over within the stale
// setting (at most a day), the charge ids are exact, and a wider window only widens the lookup, never what is refunded.
export const CREDIT_LOOKBACK_MS = 86_400_000;

// invariant(math): bound by @Interval at boot, so a setting could not be live. Short against the grace time setting (20 s) so a
// cut-off turn is refunded soon, and the pass is idempotent, so a faster tick only repeats work that moves no money.
export const FILE_TRY_REFUND_SWEEP_INTERVAL_MS = 15_000;

// invariant(wire): the one Redis key the replicas of auth-service take so only one runs the pass at a time
export const FILE_TRY_REFUND_LOCK_KEY = 'claw:job:file-try-refund-sweep';

// invariant(math): above the longest pass (one batch of database calls); the lock is freed when the pass ends
export const FILE_TRY_REFUND_LOCK_TTL_SECONDS = 120;
