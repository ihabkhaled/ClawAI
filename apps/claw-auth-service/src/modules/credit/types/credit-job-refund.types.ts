import { type CreditLedgerKind } from '../../../generated/prisma';
import { type CreditBucketSplit } from './credit.types';

export type CreditJobRefundInput = {
  userId: string;
  since: Date;
  requestIds: readonly string[];
  /**
   * Micro-USD of what these holds paid that STAYS paid: only the rest is returned (a bought Deep research budget
   * keeps what the job used). Absent or 0 = everything is returned. Never more than the holds paid.
   */
  keepMicroUsd?: bigint;
  /** What the job gave back for; names the words of the ledger row. Absent: no clips. */
  reason?: 'NO_CLIPS' | 'NO_FILE';
  /** The ledger kind of the refund rows. Default PROVIDER_FAILURE_REFUND; a bought budget's unused part is BUDGET_REFUND. */
  kind?: CreditLedgerKind;
};

/**
 * `pending`: a hold is still open, so nothing was moved; ask again. Else `refundedMicroUsd` is all
 * that was ever returned for these holds, by this call or an earlier one.
 */
export type CreditJobRefundResult = { pending: boolean; refundedMicroUsd: number };

export type CreditRefundableRow = {
  reservationId: string | null;
  kind: CreditLedgerKind;
  grantDeltaMicroUsd: bigint;
  purchasedDeltaMicroUsd: bigint;
  sourceEventId: string | null;
};

export type CreditHoldRefund = {
  reservationId: string;
  sourceEventId: string;
  split: CreditBucketSplit;
};
