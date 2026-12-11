import { CreditLedgerKind } from '../../../generated/prisma';
import { CREDIT_JOB_REFUND_SOURCE_PREFIX } from '../constants/credit-job-refund.constants';
import { type CreditHoldRefund, type CreditRefundableRow } from '../types/credit-job-refund.types';

const SPEND_KINDS: ReadonlySet<CreditLedgerKind> = new Set([
  CreditLedgerKind.CONSUMPTION,
  CreditLedgerKind.PROVIDER_FAILURE_REFUND,
]);

/**
 * What each hold still owes the user, per bucket: its spend, net of anything already returned. A hold
 * that has its job refund row, or cost nothing, is left out.
 */
export function planCreditHoldRefunds(
  reservationIds: readonly string[],
  rows: readonly CreditRefundableRow[],
): CreditHoldRefund[] {
  return reservationIds.flatMap((reservationId) => {
    const sourceEventId = `${CREDIT_JOB_REFUND_SOURCE_PREFIX}${reservationId}`;
    const own = rows.filter((row) => row.reservationId === reservationId);
    if (own.some((row) => row.sourceEventId === sourceEventId)) return [];
    let grant = 0n;
    let purchased = 0n;
    for (const row of own) {
      if (!SPEND_KINDS.has(row.kind)) continue;
      // Spend is stored negative, a refund positive: the debit is the negated sum.
      grant -= row.grantDeltaMicroUsd;
      purchased -= row.purchasedDeltaMicroUsd;
    }
    const split = {
      grantMicroUsd: grant > 0n ? grant : 0n,
      purchasedMicroUsd: purchased > 0n ? purchased : 0n,
    };
    return split.grantMicroUsd + split.purchasedMicroUsd === 0n
      ? []
      : [{ reservationId, sourceEventId, split }];
  });
}
