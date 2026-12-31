'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';

import { CREDIT_TOPUP_QUERY_KEY, CREDIT_TOPUP_QUERY_VALUE } from '@/constants/credit.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useTranslation } from '@/lib/i18n';
import type { FreeCreditNoticeProps } from '@/types/credit-notice.types';
import { formatNoticeDate, resolveCreditNoticeView } from '@/utilities/credit-notice.utility';

/** What the Free plan keeps and what needs bought credit, before and after charging is on. */
export function FreeCreditNotice({
  notice,
  isTrialEnded,
}: FreeCreditNoticeProps): ReactElement | null {
  const { t, locale } = useTranslation();
  if (notice === null) {
    return null;
  }
  // Says only what the account can do, never why its trial ended (rules/43).
  if (isTrialEnded === true) {
    return (
      <aside
        data-testid="free-credit-notice"
        className="border-border bg-card mx-auto w-full max-w-5xl rounded-xl border p-4 text-sm sm:p-6"
      >
        <p className="text-foreground">{t('billing.creditNotice.trialEnded')}</p>
      </aside>
    );
  }
  const { isCharging, date } = resolveCreditNoticeView(notice, new Date());

  let change = t('billing.creditNotice.soon');
  if (isCharging) {
    change = t('billing.creditNotice.active');
  } else if (date !== null) {
    change = t('billing.creditNotice.dated', { date: formatNoticeDate(date, locale) });
  }

  return (
    <aside
      data-testid="free-credit-notice"
      className="border-border bg-card mx-auto w-full max-w-5xl rounded-xl border p-4 text-sm sm:p-6"
    >
      <p className="text-foreground text-base font-semibold">{t('billing.creditNotice.title')}</p>
      <p className="mt-2">{change}</p>
      <p className="text-muted-foreground mt-2">{t('billing.creditNotice.staysFree')}</p>
      <p className="text-muted-foreground mt-2">{t('billing.creditNotice.paidPlans')}</p>
      {/* Credit has no use before charging starts, so nothing pushes a purchase until then. */}
      <p className="text-muted-foreground mt-2">
        {isCharging ? (
          <>
            {t('billing.creditNotice.buyNow')}{' '}
            <Link
              className="text-foreground underline"
              href={`${ROUTES.PLAN}?${CREDIT_TOPUP_QUERY_KEY}=${CREDIT_TOPUP_QUERY_VALUE}`}
            >
              {t('billing.creditNotice.buyLink')}
            </Link>
          </>
        ) : (
          t('billing.creditNotice.buyLater')
        )}
      </p>
    </aside>
  );
}
