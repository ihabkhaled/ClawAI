/** Log documents read and removed per round trip. */
export const ACCOUNT_DELETION_BATCH_SIZE = 1000;

/** Hard stop for the drain loop. Hitting it throws, so the broker retries instead of leaving rows. */
export const ACCOUNT_DELETION_MAX_ITERATIONS = 5000;
