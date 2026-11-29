// The job engine contract (leases, retries, idempotency).

export const HIGHLIGHT_LEASE_MS = 60_000;
/** The heartbeat renews the lease on its own timer, independent of unit commits. */
export const HIGHLIGHT_HEARTBEAT_MS = 10_000;
export const HIGHLIGHT_RECONCILE_MS = 5000;
export const HIGHLIGHT_MAX_UNIT_ATTEMPTS = 3;
/** Wait before attempt 2, 3 and 4 (jitter added). */
export const HIGHLIGHT_UNIT_BACKOFF_SECONDS: readonly number[] = [10, 60, 300];
/** Claims without a committed write after which a job is FAILED with HIGHLIGHT_POISON. */
export const HIGHLIGHT_MAX_STALE_CLAIMS = 5;
/** In-unit progress (ACQUIRE, RENDER) is sent over SSE at most this often. */
export const HIGHLIGHT_PROGRESS_MIN_INTERVAL_MS = 1000;
/**
 * Analysis is charged per block of this many source minutes, inside OBSERVE. One OBSERVE unit
 * (`window:N`) is exactly one charge block: `runUnit` wraps the whole unit in one
 * `ChargePort.withFixedCharge`, which can only wrap work inside a single `runUnit` call. The last
 * block of a video is shorter. Its key is highlightAnalysisChargeKey(job, startSecond, endSecond).
 */
export const HIGHLIGHT_ANALYSIS_BLOCK_MINUTES = 10;
/**
 * A charged block must finish within this long (PAYG holds expire after 15 minutes). When it cannot,
 * `plan` splits it into smaller OBSERVE units; each part is its own unit and its own charge, keyed
 * by its own source range, so a split never reuses a key and is never charged once for two parts.
 */
export const HIGHLIGHT_ANALYSIS_BLOCK_MAX_MS = 10 * 60_000;
/** The first phase of a stage (see UnitSpec.phase). */
export const HIGHLIGHT_FIRST_PHASE = 0;
/** Local signals are stored one row per this many seconds of source. */
export const HIGHLIGHT_SIGNAL_BUCKET_SECONDS = 300;
