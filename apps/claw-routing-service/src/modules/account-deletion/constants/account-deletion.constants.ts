/** Routing decisions read and removed per round trip. */
export const ACCOUNT_DELETION_BATCH_SIZE = 200;

/** Hard stop for the drain loop. Hitting it throws, so the broker retries instead of leaving rows. */
export const ACCOUNT_DELETION_MAX_ITERATIONS = 5000;

/** Prefix of the one-way placeholder that replaces the user id on config rows that are kept. */
export const ACCOUNT_DELETION_PLACEHOLDER_PREFIX = 'deleted-user-';
