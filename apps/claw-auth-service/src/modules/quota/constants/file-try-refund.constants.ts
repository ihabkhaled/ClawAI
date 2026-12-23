/** The release code of a slot whose run died or was stopped by a restart (ADR-319). It is ours. */
export const ABANDONED_CODE = 'ABANDONED';

// A revived slot is a new try: nothing of the old end carries over.
export const CLEARED_TRY_END = {
  releaseCode: null,
  tryRefundState: null,
  tryRefundAt: null,
  // invariant(db-column): the default of `try_refund_attempts`; a new try starts counting from nothing
  tryRefundAttempts: 0,
};

// invariant(math): the most refunded slots one user can have in an hour that are looked at, far above any cap
export const TURN_COUNT_ROW_LIMIT = 1000;
