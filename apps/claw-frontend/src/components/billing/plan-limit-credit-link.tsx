'use client';

import Link from 'next/link';

import { CREDIT_TOPUP_QUERY_KEY, CREDIT_TOPUP_QUERY_VALUE } from '@/constants/credit.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useCreditContinuesPastLimit } from '@/hooks/credit/use-credit-continues-past-limit';
import type { PlanLimitCreditLinkProps } from '@/types/credit-component.types';

/** "Add credit" beside a reached monthly limit; nothing while credit would not lift it. */
export function PlanLimitCreditLink({ t }: PlanLimitCreditLinkProps): React.ReactElement | null {
  const continues = useCreditContinuesPastLimit();
  return continues ? (
    <Link
      className="text-sm underline"
      href={`${ROUTES.PLAN}?${CREDIT_TOPUP_QUERY_KEY}=${CREDIT_TOPUP_QUERY_VALUE}`}
    >
      {t('highlights.job.addCredit')}
    </Link>
  ) : null;
}
