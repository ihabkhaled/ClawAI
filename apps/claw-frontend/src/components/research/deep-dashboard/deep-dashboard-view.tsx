'use client';

import { PageHeader } from '@/components/common/page-header';
import { DeepDashboardBreakdown } from '@/components/research/deep-dashboard/deep-dashboard-breakdown';
import { DeepDashboardJobs } from '@/components/research/deep-dashboard/deep-dashboard-jobs';
import { DeepDashboardMeasures } from '@/components/research/deep-dashboard/deep-dashboard-measures';
import { DeepDashboardSwitches } from '@/components/research/deep-dashboard/deep-dashboard-switches';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { DEEP_DASHBOARD_WINDOWS } from '@/constants/deep-research-dashboard.constants';
import { useDeepResearchDashboard } from '@/hooks/research/use-deep-research-dashboard';
import { useDeepResearchDashboardJobs } from '@/hooks/research/use-deep-research-dashboard-jobs';

/** The admin Deep research dashboard: switches and queue, K1-K3, spend, refunds, and every user's jobs. */
export function DeepDashboardView(): React.ReactElement {
  const board = useDeepResearchDashboard();
  const jobs = useDeepResearchDashboardJobs();
  const { t, locale, overview } = board;
  return (
    <div className="flex flex-col gap-6" data-testid="deep-dashboard">
      <PageHeader
        title={t('deepResearchDashboard.title')}
        description={t('deepResearchDashboard.description')}
        actions={
          <Select
            value={String(board.days)}
            onValueChange={(value) => board.setDays(Number(value))}
          >
            <SelectTrigger
              aria-label={t('deepResearchDashboard.windowLabel')}
              className="w-44"
              data-testid="deep-dashboard-window"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEEP_DASHBOARD_WINDOWS.map((days) => (
                <SelectItem key={days} value={String(days)}>
                  {t('deepResearchDashboard.windowDays', { days })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <p className="text-muted-foreground text-xs">{t('deepResearchDashboard.privacyNote')}</p>
      {board.isLoading ? (
        <div
          role="status"
          aria-label={t('deepResearchDashboard.loading')}
          className="flex flex-col gap-3"
        >
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : null}
      {board.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3"
          data-testid="deep-dashboard-error"
        >
          <p className="text-destructive text-sm">{t('deepResearchDashboard.loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={board.retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {overview === null ? null : (
        <>
          <DeepDashboardSwitches overview={overview} t={t} locale={locale} />
          <DeepDashboardMeasures overview={overview} t={t} locale={locale} />
          <DeepDashboardBreakdown overview={overview} t={t} locale={locale} />
        </>
      )}
      <DeepDashboardJobs jobs={jobs} />
    </div>
  );
}
