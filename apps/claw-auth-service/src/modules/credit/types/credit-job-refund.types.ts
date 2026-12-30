import { type CreditLedgerKind } from '../../../generated/prisma';
import { type CreditBucketSplit } from './credit.types';

/**
 * What stays paid of a job, and the one key its refund is written under. They travel together: a kept part spread
 * over several holds has many right answers, so the holds are refunded in ONE batch or not at all.
 */
export type CreditKeptPart = {
  /**
   * Micro-USD of what these holds paid that STAYS paid: only the rest is returned (a bought Deep research budget
   * keeps what the job used). 0 = everything is returned. Never more than the holds paid.
   */
  keepMicroUsd: bigint;
  /** Unique per job and attempt. A second batch of the same job is refused whole by the ledger. */
  batchKey: string;
};

export type CreditJobRefundInput = {
  userId: string;
  since: Date;
  requestIds: readonly string[];
  /** What the job gave back for; names the words of the ledger row. Absent: no clips. */
  reason?: 'NO_CLIPS' | 'NO_FILE';
  /** The ledger kind of the refund rows. Default PROVIDER_FAILURE_REFUND; a bought budget's unused part is BUDGET_REFUND. */
  kind?: CreditLedgerKind;
} & (CreditKeptPart | { keepMicroUsd?: undefined; batchKey?: undefined });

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

/** What one hold paid, per bucket, and whether a job refund of it is already in the ledger. */
export type CreditHoldDebit = {
  reservationId: string;
  split: CreditBucketSplit;
  returned: boolean;
};
