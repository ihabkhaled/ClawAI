import { type CreditLedgerKind } from '../../../generated/prisma';
import { type CreditBucketSplit } from './credit.types';

export type CreditJobRefundInput = {
  userId: string;
  since: Date;
  requestIds: readonly string[];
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
