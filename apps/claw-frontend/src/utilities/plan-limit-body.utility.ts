// Apart from credit.utility on purpose: public pages import that file, and these keys are built.
import type { PaygWalletSnapshot } from '@claw/shared-types';

import type { TranslateFunction } from '@/types/i18n.types';
import { formatPlanMonthReset, isCreditMetered } from '@/utilities/credit.utility';

/**
 * The body of the reached monthly limit: it names buying credit only while credit would lift the limit, and
 * the reset day only when it is known (`<key>Credit`, `<key>Dated`, `<key>CreditDated`).
 */
export function planLimitBody(
  key: string,
  wallet: PaygWalletSnapshot | null,
  locale: string,
  t: TranslateFunction,
): string {
  const offer = isCreditMetered(wallet) ? `${key}Credit` : key;
  const date = formatPlanMonthReset(wallet, locale);
  return date === null ? t(offer) : t(`${offer}Dated`, { date });
}
