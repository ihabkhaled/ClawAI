// What a job cost the user (owner decision 2026-11-30): the debit auth recorded, never the amount
// counted against the approval, and never a provider price.

import type { HighlightJobSummary } from '@claw/shared-types';

import { CREDIT_LEDGER_FRACTION_DIGITS } from '@/constants/credit.constants';
import { HIGHLIGHT_WALLET_KEYS } from '@/constants/highlight.constants';
import type { HighlightWalletScope } from '@/enums/highlight.enum';
import type { TranslateFunction } from '@/types';
import { formatMicroUsd } from '@/utilities/credit.utility';

/** "Covered" only when nothing was approved: then nothing can ever be taken from the wallet. */
export function highlightWalletMessage(input: {
  job: Pick<
    HighlightJobSummary,
    'walletChargeMicroUsd' | 'modelsPaidByClawAi' | 'approvedMaxMicroUsd'
  >;
  scope: HighlightWalletScope;
  t: TranslateFunction;
  locale: string;
}): string {
  const { job, scope, t, locale } = input;
  const keys = HIGHLIGHT_WALLET_KEYS[scope];
  const charge = job.walletChargeMicroUsd;
  if (charge === null) {
    return t(keys.unknown);
  }
  if (charge === 0) {
    const isCovered = job.modelsPaidByClawAi && job.approvedMaxMicroUsd === 0;
    return t(isCovered ? keys.covered : keys.nothing);
  }
  // As many digits as the credit history, so the two always read as the same debit.
  return t(keys.charged, {
    amount: formatMicroUsd(charge, locale, CREDIT_LEDGER_FRACTION_DIGITS),
  });
}
