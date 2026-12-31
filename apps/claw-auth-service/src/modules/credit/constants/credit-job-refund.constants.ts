/** Bound of one `POST internal/credit/job-refund`: a job's holds fit well inside it. */
export const CREDIT_JOB_REFUND_MAX_REQUEST_IDS = 2_000;
/** With the reservation id (or the key of the job's batch) it is the ledger's unique key: a hold is refunded once. */
export const CREDIT_JOB_REFUND_SOURCE_PREFIX = 'job-refund:';
/** What a job gave back for: the words shown to the user on the ledger row follow it. */
export const CREDIT_JOB_REFUND_KINDS = ['NO_CLIPS', 'NO_FILE'] as const;

/** Shown to the user on the ledger row. The default is the first user of this refund, Highlight Studio. */
export const CREDIT_JOB_REFUND_REASONS: Record<(typeof CREDIT_JOB_REFUND_KINDS)[number], string> = {
  NO_CLIPS: 'Refund: the job delivered no clips',
  NO_FILE: 'Refund: no file was made',
};

export const CREDIT_JOB_REFUND_REASON = CREDIT_JOB_REFUND_REASONS.NO_CLIPS;
