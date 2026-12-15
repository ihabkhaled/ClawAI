/**
 * ADR-250: what the platform may pay for calls to a user's pick that the user is not charged for
 * (an unusable reply, or a call whose outcome is unknown). These are safety limits, not prices.
 */

/** A pick stops being called for a job once it gave this many more unusable replies than usable. */
export const HIGHLIGHT_UNUSABLE_MODEL_STOP_AFTER = 4;
/** And after this many unusable replies in one job, however many usable ones it gave. */
export const HIGHLIGHT_UNUSABLE_MODEL_HARD_LIMIT = 8;
/**
 * What one user's unpaid calls may cost the platform in one UTC day, in all jobs together, is the policy's
 * `unpaidDailyLimitMicroUsd` (default HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD, ADR-305). Reaching it
 * never fails a job.
 */
/** One chat request id is dialled for unpaid answers at most this often. */
export const HIGHLIGHT_UNPAID_DIALS_PER_REQUEST = 3;
/** Starts the cost row key of every billed pick dial the user did not pay for (or not yet). */
export const HIGHLIGHT_ABSORBED_KEY_PREFIX = 'absorbed:';
