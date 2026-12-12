/** Threads taken from the user's list in one round. */
export const ACCOUNT_DELETION_THREAD_BATCH = 200;

/** Messages removed in one statement group, so one long thread never holds a transaction for minutes. */
export const ACCOUNT_DELETION_MESSAGE_BATCH = 500;

/** Shares, receipts, delivery records and prompt templates removed in one round. */
export const ACCOUNT_DELETION_ROW_BATCH = 500;

/**
 * Safety cap on the rounds of any one loop. Reaching it throws, so the broker retries and the next
 * delivery carries on from what is left, instead of a loop that never ends.
 */
export const ACCOUNT_DELETION_MAX_ITERATIONS = 10_000;

/** Shared-image copies asked of file-service at once. */
export const ACCOUNT_DELETION_COPY_CONCURRENCY = 10;

/** Redis keys removed in one `DEL`. */
export const ACCOUNT_DELETION_REDIS_DEL_CHUNK = 100;
