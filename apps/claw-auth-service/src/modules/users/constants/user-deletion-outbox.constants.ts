export const USER_DELETION_OUTBOX_BATCH_SIZE = 20;
export const USER_DELETION_OUTBOX_POLL_INTERVAL_MS = 10_000;
export const USER_DELETION_OUTBOX_STALE_PUBLISHING_MS = 5 * 60_000;
export const USER_DELETION_OUTBOX_RETRY_BASE_DELAY_MS = 5_000;
export const USER_DELETION_OUTBOX_RETRY_MAX_DELAY_MS = 5 * 60_000;

/**
 * The same `user.deleted` event is delivered once per entry, counted from the deletion (ADR-293):
 * now, after the access tokens have all expired and requests in flight have ended (1 h), and a
 * day later as the last safety net for a consumer that was down or kept failing.
 */
export const USER_DELETION_DELIVERY_DELAYS_MS: readonly number[] = [
  0,
  60 * 60_000,
  24 * 60 * 60_000,
];

/** Placeholder written in place of the user id on rows that must be kept (ledgers, audit). */
export const ERASED_USER_PLACEHOLDER_PREFIX = 'deleted:';

/** Redis scans made per account and delivery; each scan covers a bounded page of keys. */
export const USER_REDIS_PURGE_MAX_ITERATIONS = 200;
export const USER_REDIS_PURGE_SCAN_COUNT = 200;
/** Redis never holds up a deletion: each purge call gives up after this long (ADR-269). */
export const USER_REDIS_PURGE_TIMEOUT_MS = 3000;
