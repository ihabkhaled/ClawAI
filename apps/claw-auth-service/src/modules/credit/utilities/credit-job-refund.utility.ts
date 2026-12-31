import { CreditLedgerKind } from '../../../generated/prisma';
import { CREDIT_JOB_REFUND_SOURCE_PREFIX } from '../constants/credit-job-refund.constants';
import {
  type CreditHoldDebit,
  type CreditHoldRefund,
  type CreditKeptPart,
  type CreditRefundableRow,
} from '../types/credit-job-refund.types';

const SPEND_KINDS: ReadonlySet<CreditLedgerKind> = new Set([
  CreditLedgerKind.CONSUMPTION,
  CreditLedgerKind.PROVIDER_FAILURE_REFUND,
  CreditLedgerKind.BUDGET_REFUND,
]);

/**
 * What the holds of a job still owe the user, per bucket. Without a kept part each hold stands alone: it gets back
 * its spend, net of anything already returned. With one, the holds are one batch (`planBatch`).
 */
export function planCreditHoldRefunds(
  reservationIds: readonly string[],
  rows: readonly CreditRefundableRow[],
  kept?: CreditKeptPart,
): CreditHoldRefund[] {
  const debits = reservationIds.map((id) => debitOf(id, rows));
  if (kept !== undefined) return planBatch(debits, kept);
  return debits
    .filter((debit) => !debit.returned && paid(debit))
    .map(({ reservationId, split }) => ({
      reservationId,
      sourceEventId: holdKey(reservationId),
      split,
    }));
}

/**
 * The refund of several charges that keep one part between them. Planned once for all of them: when any was already
 * returned the batch has landed and nothing is left to do, whatever part a repeat asks to keep.
 *
 * The kept part comes off the plan credit of EVERY charge first (it expires), then off bought credit, so the user
 * gets back the credit worth most. The charges are sorted: two callers that read them in a different order plan the
 * same rows, and a batch over several charges carries the key of the job, so only one can land.
 */
function planBatch(debits: readonly CreditHoldDebit[], kept: CreditKeptPart): CreditHoldRefund[] {
  if (debits.some((debit) => debit.returned)) return [];
  const paying = debits.filter(paid).sort((a, b) => (a.reservationId < b.reservationId ? -1 : 1));
  let keep = kept.keepMicroUsd > 0n ? kept.keepMicroUsd : 0n;
  const lessKept = (amount: bigint): bigint => {
    const taken = keep < amount ? keep : amount;
    keep -= taken;
    return amount - taken;
  };
  const owed = paying
    .map((debit) => ({
      ...debit,
      split: { ...debit.split, grantMicroUsd: lessKept(debit.split.grantMicroUsd) },
    }))
    // A second pass on purpose: no bought credit is kept before the plan credit of every charge is used up.
    .map((debit) => ({
      ...debit,
      split: { ...debit.split, purchasedMicroUsd: lessKept(debit.split.purchasedMicroUsd) },
    }));
  // One charge keeps the key of its hold: an earlier image that settles the same job at the same moment writes it too.
  const jobKey = paying.length > 1 ? `${CREDIT_JOB_REFUND_SOURCE_PREFIX}${kept.batchKey}` : null;
  return owed.filter(paid).map(({ reservationId, split }, index) => ({
    reservationId,
    sourceEventId: index === 0 && jobKey !== null ? jobKey : holdKey(reservationId),
    split,
  }));
}

function debitOf(reservationId: string, rows: readonly CreditRefundableRow[]): CreditHoldDebit {
  const own = rows.filter((row) => row.reservationId === reservationId);
  let grant = 0n;
  let purchased = 0n;
  for (const row of own) {
    if (!SPEND_KINDS.has(row.kind)) continue;
    // Spend is stored negative, a refund positive: the debit is the negated sum.
    grant -= row.grantDeltaMicroUsd;
    purchased -= row.purchasedDeltaMicroUsd;
  }
  return {
    reservationId,
    split: {
      grantMicroUsd: grant > 0n ? grant : 0n,
      purchasedMicroUsd: purchased > 0n ? purchased : 0n,
    },
    returned: own.some((row) => row.sourceEventId?.startsWith(CREDIT_JOB_REFUND_SOURCE_PREFIX)),
  };
}

function paid({ split }: Pick<CreditHoldDebit, 'split'>): boolean {
  return split.grantMicroUsd + split.purchasedMicroUsd > 0n;
}

function holdKey(reservationId: string): string {
  return `${CREDIT_JOB_REFUND_SOURCE_PREFIX}${reservationId}`;
}
