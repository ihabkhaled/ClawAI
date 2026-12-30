'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';

import { ROUTES } from '@/constants/routes.constants';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PricingStageNoticeProps } from '@/types/pricing-stage.types';
import { localisePath } from '@/utilities/locale.utility';

/**
 * "Prices and limits are still being tuned". One component and one key set for every surface, public
 * and in-app, so no page words it differently. Whether to draw it is the caller's job: the admin
 * setting `auth.billing.pricingStageNotice.enabled`.
 */
export function PricingStageNotice({ className }: PricingStageNoticeProps): ReactElement {
  const { t, locale } = useTranslation();
  const title = t('billing.pricingStage.title');
  return (
    <aside
      aria-label={title}
      data-testid="pricing-stage-notice"
      className={cn(
        'border-border bg-muted/30 text-muted-foreground w-full rounded-lg border p-4 text-start text-sm leading-relaxed',
        className,
      )}
    >
      <p className="text-foreground font-semibold">{title}</p>
      <p className="mt-2">{t('billing.pricingStage.body')}</p>
      <p className="mt-2">{t('billing.pricingStage.notFreeTrial')}</p>
      <p className="mt-2">{t('billing.pricingStage.commitments')}</p>
      <p className="mt-2">
        {t('billing.pricingStage.suggest')}{' '}
        <Link
          className="text-foreground touch:min-h-11 touch:inline-flex touch:items-center underline underline-offset-4"
          href={localisePath(ROUTES.CONTACT, locale)}
        >
          {t('billing.pricingStage.suggestLink')}
        </Link>
      </p>
    </aside>
  );
}
