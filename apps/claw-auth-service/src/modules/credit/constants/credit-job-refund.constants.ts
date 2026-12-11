/** Bound of one `POST internal/credit/job-refund`: a job's holds fit well inside it. */
export const CREDIT_JOB_REFUND_MAX_REQUEST_IDS = 2_000;
/** With the reservation id it is the ledger's unique key: a hold is refunded once. */
export const CREDIT_JOB_REFUND_SOURCE_PREFIX = 'job-refund:';
/** Shown to the user on the ledger row. */
export const CREDIT_JOB_REFUND_REASON = 'Refund: the job delivered no clips';
