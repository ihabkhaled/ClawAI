import Link from 'next/link';

import { PortalPricingStageNotice } from '@/components/billing/portal-pricing-stage-notice';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { ScrollRegion } from '@/components/common/scroll-region';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HIGHLIGHT_PLANS_COMPARED_ID } from '@/constants/highlight-plan-limits.constants';
import { cn } from '@/lib/utils';
import type { HighlightPlansComparedProps } from '@/types/highlight-plan-limits.types';

/**
 * Every plan's Highlight limits in one compact table, the caller's plan marked in words as well
 * as colour. Loading, error and the way to `/plan` are part of it; the data is the live policy.
 */
export function HighlightPlansCompared({ plans }: HighlightPlansComparedProps): React.ReactElement {
  const { t, rows } = plans;
  const caption = t('highlightPlans.app.comparedCaption');
  return (
    <div id={HIGHLIGHT_PLANS_COMPARED_ID} className="mt-3 flex flex-col gap-3">
      <p className="text-muted-foreground text-start text-xs">
        {t('highlightPlans.app.comparedIntro')}
      </p>
      <PortalPricingStageNotice />
      {plans.isLoading ? <LoadingSpinner label={t('highlightPlans.app.loading')} /> : null}
      {plans.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2">
          <p className="text-destructive text-sm">{t('highlightPlans.app.error')}</p>
          <Button type="button" variant="outline" size="sm" onClick={plans.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {rows.length === 0 ? null : (
        <ScrollRegion label={caption} className="border-border overflow-x-auto rounded-md border">
          <table
            className="w-full text-start text-xs sm:text-sm"
            data-testid="highlight-plans-table"
          >
            <caption className="sr-only">{caption}</caption>
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('highlightPlans.app.columnPlan')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('highlightPlans.app.columnJobs')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('highlightPlans.app.columnVideo')}
                </th>
                <th scope="col" className="px-3 py-2 text-start font-medium">
                  {t('highlightPlans.app.columnClips')}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.slug}
                  data-plan={row.slug}
                  aria-current={row.isCurrent ? 'true' : undefined}
                  className={cn('border-border border-t', row.isCurrent && 'bg-primary/10')}
                >
                  <th scope="row" className="px-3 py-2 text-start font-semibold">
                    <span className="me-2">{row.name}</span>
                    {row.isCurrent ? (
                      <Badge variant="info" className="inline-flex">
                        {t('highlightPlans.app.yourPlan')}
                      </Badge>
                    ) : null}
                  </th>
                  <td className="px-3 py-2 tabular-nums">
                    <bdi>{row.jobsPerMonth}</bdi>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <bdi>{row.longestVideo}</bdi>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    <bdi>{row.clipsPerJob}</bdi>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <Link
        href={plans.planHref}
        className="text-primary touch:min-h-11 inline-flex w-fit items-center text-sm underline-offset-4 hover:underline"
      >
        {t('highlightPlans.app.planLink')}
      </Link>
    </div>
  );
}
