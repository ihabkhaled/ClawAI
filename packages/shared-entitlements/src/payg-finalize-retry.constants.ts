// invariant(wire): first wait before a lost settle is sent again; the wait then doubles up to the longest below
export const PAYG_FINALIZE_RETRY_BASE_DELAY_MS = 2_000;

// invariant(wire): the longest wait between two tries; a settle is never given up, so it keeps coming back at this pace
export const PAYG_FINALIZE_RETRY_MAX_DELAY_MS = 300_000;

// invariant(math): settles one process keeps waiting for a retry; past it the settle is only saved to the store and logged
export const PAYG_FINALIZE_RETRY_MAX_PENDING = 5_000;

// invariant(wire): a settle answered with one of these can never succeed by repeating, so it is dropped and logged
export const PAYG_FINALIZE_REFUSED_STATUSES: ReadonlySet<number> = new Set([400, 404, 413, 422]);

// invariant(wire): seeded defaults of the two registry settings below; the services read the admin value, these apply
// only when a service passes none or an unusable one. Wait between two sweeps of the store for settles no process retries.
export const PAYG_FINALIZE_REPLAY_INTERVAL_MS = 60_000;

// invariant(wire): settles one sweep of the store sends, oldest first
export const PAYG_FINALIZE_REPLAY_BATCH_SIZE = 50;
