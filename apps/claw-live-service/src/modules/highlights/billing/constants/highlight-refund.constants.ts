// Refunds of jobs that delivered no clip (ADR-280).

export const HIGHLIGHT_REFUND_PATH = '/api/v1/internal/credit/job-refund';
export const HIGHLIGHT_REFUND_TIMEOUT_MS = 10_000;
/** auth-service's bound on one request. */
export const HIGHLIGHT_REFUND_MAX_REQUEST_IDS = 2_000;
export const HIGHLIGHT_REFUND_INTERVAL_MS = 60_000;
export const HIGHLIGHT_REFUND_BATCH = 20;
/** The wait after an attempt that could not finish doubles from this, up to the cap. */
export const HIGHLIGHT_REFUND_RETRY_MS = 60_000;
export const HIGHLIGHT_REFUND_MAX_RETRY_MS = 60 * 60_000;
/**
 * A call still on the wire when the job failed can be charged for a few minutes more (auth releases
 * an abandoned hold after 15). A refund is closed only by a pass after this, which returns any such
 * late charge too.
 */
export const HIGHLIGHT_REFUND_SETTLE_WINDOW_MS = 20 * 60_000;
