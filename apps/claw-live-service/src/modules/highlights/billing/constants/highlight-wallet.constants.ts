export const HIGHLIGHT_AUTH_DEBIT_PATH = '/api/v1/internal/credit/job-debits';
export const HIGHLIGHT_AUTH_DEBIT_TIMEOUT_MS = 5_000;
/** auth-service's bounds on one question: groups, and request ids over all of them. */
export const HIGHLIGHT_AUTH_DEBIT_MAX_GROUPS = 50;
export const HIGHLIGHT_AUTH_DEBIT_MAX_REQUEST_IDS = 2_000;
/** Looked back past the job's creation, so a clock difference between services hides no hold. */
export const HIGHLIGHT_AUTH_DEBIT_CLOCK_MARGIN_MS = 60 * 60_000;
