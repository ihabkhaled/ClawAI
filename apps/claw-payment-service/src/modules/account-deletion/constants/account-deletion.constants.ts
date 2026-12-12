import { SubscriptionStatus } from '@claw/shared-types';

/** Rows removed per statement. Keeps one purge from holding a long lock or a huge id list. */
export const ACCOUNT_DELETION_BATCH_SIZE = 500;

/** Safety cap on batches per table per run; the broker retry (and the later rounds) resume. */
export const ACCOUNT_DELETION_MAX_BATCHES = 400;

/** Cancelling a provider subscription is capped so one slow call cannot stall the purge. */
export const ACCOUNT_DELETION_MAX_GATEWAY_CANCELS = 500;

/** The last re-publish of `user.deleted` (+24h). Only here may erasure go on after a gateway cancel failed. */
export const ACCOUNT_DELETION_FINAL_ROUND = 2;

/** A kept ledger row carries this prefix, then a one-way hash. The invoice trigger checks it. */
export const ERASED_USER_ID_PREFIX = 'erased:';

/** Transaction-local PostgreSQL setting that lets the invoice trigger accept the placeholder. */
export const ACCOUNT_ERASURE_SETTING = 'claw.account_erasure';

/** The ledger rewrite is a handful of statements; the default 5 s is too tight on a cold pool. */
export const ACCOUNT_ERASURE_TRANSACTION_TIMEOUT_MS = 30_000;

export const ERASED_BILLING_CUSTOMER_STATUS = 'ERASED';

/** Replaces the operator's free-text refund reason, which can name the person. */
export const ERASED_REFUND_REASON = 'ACCOUNT_ERASED';

/** Sent to the gateway when a recurring subscription is cancelled because the account is gone. */
export const ACCOUNT_DELETION_CANCEL_REASON = 'Account deleted';

/** Statuses that can still renew or charge; the same set reconciliation treats as live. */
export const LIVE_SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.PENDING,
  SubscriptionStatus.INCOMPLETE,
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
  SubscriptionStatus.PAUSED,
  SubscriptionStatus.CANCEL_AT_PERIOD_END,
];
