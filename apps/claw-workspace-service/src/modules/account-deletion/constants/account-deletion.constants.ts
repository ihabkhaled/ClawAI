/** Rows read and removed per round trip, so one very large account never holds one long statement. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Connectors handled per loop: each one is revoked at its provider, then purged with its children. */
export const ACCOUNT_DELETION_CONNECTOR_BATCH_SIZE = 25;

/** Hard stop for every drain loop. Hitting it throws, so the broker retries instead of leaving rows. */
export const ACCOUNT_DELETION_MAX_ITERATIONS = 2000;

/** Prefix of the one-way placeholder that replaces the user id on rows that are kept. */
export const ACCOUNT_DELETION_PLACEHOLDER_PREFIX = 'deleted-user-';
