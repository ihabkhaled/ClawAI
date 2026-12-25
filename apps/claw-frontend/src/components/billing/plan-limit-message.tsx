'use client';

import { PlanLimitMessageKey } from '@/enums/plan-limit-message-key.enum';
import { useCreditWallet } from '@/hooks/credit/use-credit-wallet';
import type { PlanLimitMessageProps } from '@/types/credit-component.types';
import { isCreditMetered } from '@/utilities/credit.utility';
import { planLimitBody } from '@/utilities/plan-limit-body.utility';

/** The monthly limit sentence: credit only while credit would really help, the reset day when it is known. */
export function PlanLimitMessage({
  messageKey,
  t,
  locale,
}: PlanLimitMessageProps): React.ReactElement {
  const { wallet } = useCreditWallet();
  // The card sentence says when the month starts again; the short one only that the limit is reached.
  if (messageKey === PlanLimitMessageKey.Card && locale !== undefined) {
    return <>{planLimitBody(messageKey, wallet, locale, t)}</>;
  }
  return <>{t(isCreditMetered(wallet) ? `${messageKey}Credit` : messageKey)}</>;
}
