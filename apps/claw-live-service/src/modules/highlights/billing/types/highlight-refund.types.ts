export type HighlightRefundReply = {
  pending: boolean;
  refundedMicroUsd: number;
};

/** What one pass writes to a refund row. */
export type HighlightRefundProgress = {
  refundedMicroUsd: bigint;
  /** Null while a later pass still has to look for a late charge. */
  completedAt: Date | null;
  nextAttemptAt: Date;
};
