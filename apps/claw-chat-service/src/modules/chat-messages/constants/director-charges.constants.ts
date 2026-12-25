export const DIRECTOR_REFUND_PATH = '/api/v1/internal/credit/job-refund';

/** The ledger kind auth-service shows for it: "Refund: no file was made". */
export const DIRECTOR_REFUND_REASON = 'NO_FILE';

// invariant(wire): only bounds the ledger read; a hold a restarted turn named is far younger than this.
export const DIRECTOR_REFUND_LOOKBACK_MS = 86_400_000;

// invariant(wire): the refund limit is named "per hour"; this is that hour.
export const DIRECTOR_REFUND_WINDOW_MS = 3_600_000;
