/** Rows handled per query. One huge account is purged in many short statements, never one long one. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Safety cap on loop turns per table. Hitting it throws, so the broker retries the rest. */
export const ACCOUNT_DELETION_MAX_BATCHES = 2000;

/** What replaces the user id on a spend-ledger row that is kept for the platform's budget sums. */
export const ACCOUNT_DELETION_PLACEHOLDER_PREFIX = 'deleted:';
