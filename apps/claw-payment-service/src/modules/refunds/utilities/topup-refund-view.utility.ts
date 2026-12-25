import {
  proportionalCreditMicroUsd,
  readCreditTopupSnapshot,
} from '../../billing/utilities/credit-topup-snapshot.utility';
import { RefundStatus } from '../../../generated/prisma';
import { type OpenTopupRefund } from '../types/refund.types';
import { type AdminTopupTransaction, type BoughtCreditCharge } from '../types/topup-refund.types';
import { toAutomaticRefundState } from './automatic-refund-state.utility';
import { calculateRemainingRefundableMinor } from './refund-balance.utility';
import { moneyForCreditMinor } from './topup-refund-cap.utility';

/** Credit the balance may still show although a refund has already claimed it. */
export function claimedCreditMicroUsd(
  open: ReadonlyArray<OpenTopupRefund>,
  unsettledCredits: ReadonlyArray<string>,
): bigint {
  const held = open.reduce((total, refund) => {
    const snapshot = readCreditTopupSnapshot(refund.priceSnapshot);
    return (
      total +
      proportionalCreditMicroUsd(
        BigInt(snapshot?.creditMicroUsd ?? 0),
        refund.amountMinor,
        refund.chargedMinor,
      )
    );
  }, 0n);
  return unsettledCredits.reduce((total, credit) => total + BigInt(credit), held);
}

/** `freeMicroUsd` is the user's unspent, unclaimed bought credit; null when it could not be read. */
export function toAdminTopupTransaction(
  charge: BoughtCreditCharge & { capturedAt: Date },
  freeMicroUsd: bigint | null,
  staleBefore: Date,
): AdminTopupTransaction {
  const remaining = calculateRemainingRefundableMinor(
    charge.amountMinor,
    charge.refunds
      .filter((refund) => refund.status !== RefundStatus.FAILED)
      .map((refund) => refund.amountMinor),
  );
  const sumOf = (status: RefundStatus): number =>
    charge.refunds
      .filter((refund) => refund.status === status)
      .reduce((total, refund) => total + refund.amountMinor, 0);
  const snapshot = readCreditTopupSnapshot(charge.priceSnapshotJson);
  const unspent =
    freeMicroUsd === null || snapshot === null
      ? null
      : Math.min(
          charge.amountMinor,
          moneyForCreditMinor(freeMicroUsd, BigInt(snapshot.creditMicroUsd), charge.amountMinor),
        );
  return {
    id: charge.id,
    userId: charge.userId,
    gateway: charge.gateway,
    currency: charge.currency,
    capturedAt: charge.capturedAt.toISOString(),
    paidAmountMinor: charge.amountMinor,
    refundedAmountMinor: sumOf(RefundStatus.SUCCEEDED),
    pendingAmountMinor: sumOf(RefundStatus.PENDING),
    remainingAmountMinor: remaining,
    unspentAmountMinor: unspent,
    refundableAmountMinor: unspent === null ? null : Math.min(remaining, unspent),
    automaticRefund: toAutomaticRefundState(charge.refunds, staleBefore),
  };
}
