/** Rows removed per query. One huge account is purged in many short statements, never one long one. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Context packs carry child rows (items, versions, usages), so they go in smaller batches. */
export const ACCOUNT_DELETION_PACK_BATCH_SIZE = 100;

/** Safety cap on loop turns per table. Hitting it throws, so the broker retries the rest. */
export const ACCOUNT_DELETION_MAX_BATCHES = 2000;
