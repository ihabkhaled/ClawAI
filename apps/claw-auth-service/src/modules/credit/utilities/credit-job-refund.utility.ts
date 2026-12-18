import { CreditLedgerKind } from '../../../generated/prisma';
import { CREDIT_JOB_REFUND_SOURCE_PREFIX } from '../constants/credit-job-refund.constants';
import { type CreditHoldRefund, type CreditRefundableRow } from '../types/credit-job-refund.types';

const SPEND_KINDS: ReadonlySet<CreditLedgerKind> = new Set([
  CreditLedgerKind.CONSUMPTION,
  CreditLedgerKind.PROVIDER_FAILURE_REFUND,
  CreditLedgerKind.BUDGET_REFUND,
]);

/**
 * What each hold still owes the user, per bucket: its spend, net of anything already returned. A hold
 * that has its job refund row, or cost nothing, is left out.
 */
export function planCreditHoldRefunds(
  reservationIds: readonly string[],
  rows: readonly CreditRefundableRow[],
  keepMicroUsd = 0n,
): CreditHoldRefund[] {
  // What stays paid comes off the grant bucket first (it expires), then the purchased one (it does not),
  // so a partial refund returns the credit that is worth most to the user. Spread across holds in order.
  let keep = keepMicroUsd > 0n ? keepMicroUsd : 0n;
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
    let grantBack = grant > 0n ? grant : 0n;
    let purchasedBack = purchased > 0n ? purchased : 0n;
    const keptFromGrant = keep < grantBack ? keep : grantBack;
    grantBack -= keptFromGrant;
    keep -= keptFromGrant;
    const keptFromPurchased = keep < purchasedBack ? keep : purchasedBack;
    purchasedBack -= keptFromPurchased;
    keep -= keptFromPurchased;
    const split = { grantMicroUsd: grantBack, purchasedMicroUsd: purchasedBack };
    return split.grantMicroUsd + split.purchasedMicroUsd === 0n
      ? []
      : [{ reservationId, sourceEventId, split }];
  });
}
