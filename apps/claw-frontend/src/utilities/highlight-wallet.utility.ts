// What a job cost the user (owner decision 2026-11-30): the debit auth recorded, never the amount
// counted against the approval, and never a provider price.

import { HighlightRefundStatus } from '@claw/shared-types';
import type { HighlightJobSummary } from '@claw/shared-types';

import { CREDIT_LEDGER_FRACTION_DIGITS } from '@/constants/credit.constants';
import { HIGHLIGHT_WALLET_KEYS } from '@/constants/highlight.constants';
import type { HighlightWalletScope } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import { formatMicroUsd } from '@/utilities/credit.utility';

/**
 * "Covered" only when nothing was approved: then nothing can ever be taken from the wallet. A job
 * that delivered no clip says what was given back instead (ADR-280).
 */
export function highlightWalletMessage(input: {
  job: Pick<
    HighlightJobSummary,
    'walletChargeMicroUsd' | 'modelsPaidByClawAi' | 'approvedMaxMicroUsd' | 'refund'
  >;
  scope: HighlightWalletScope;
  t: TranslateFunction;
  locale: string;
}): string {
  const { job, scope, t, locale } = input;
  const keys = HIGHLIGHT_WALLET_KEYS[scope];
  // As many digits as the credit history, so the two always read as the same amount.
  const money = (microUsd: number): string =>
    formatMicroUsd(microUsd, locale, CREDIT_LEDGER_FRACTION_DIGITS);
  const { refund } = job;
  if (refund) {
    if (refund.status === HighlightRefundStatus.PENDING) {
      return t(keys.refundPending);
    }
    const amount = refund.amountMicroUsd ?? 0;
    return amount > 0 ? t(keys.refunded, { amount: money(amount) }) : t(keys.nothing);
  }
  const charge = job.walletChargeMicroUsd;
  if (charge === null) {
    return t(keys.unknown);
  }
  if (charge === 0) {
    const isCovered = job.modelsPaidByClawAi && job.approvedMaxMicroUsd === 0;
    return t(isCovered ? keys.covered : keys.nothing);
  }
  return t(keys.charged, { amount: money(charge) });
}
