import Link from 'next/link';

import { DeepDashboardStat } from '@/components/research/deep-dashboard/deep-dashboard-stat';
import { Badge } from '@/components/ui/badge';
import { ROUTES } from '@/constants/routes.constants';
import type { DeepDashboardSectionProps } from '@/types/deep-research-dashboard.types';
import { formatDashboardWait } from '@/utilities/deep-research-dashboard.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** The kill switch and the daily cap, read here and edited on the Research budgets page (one place stores them). */
export function DeepDashboardSwitches({
  overview,
  t,
  locale,
}: DeepDashboardSectionProps): React.ReactElement {
  const { switches, queue } = overview;
  return (
    <section aria-labelledby="deep-dashboard-switches" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="deep-dashboard-switches" className="text-base font-semibold">
          {t('deepResearchDashboard.switches.title')}
        </h2>
        <Badge variant={switches.enabled ? 'success' : 'destructive'} data-testid="deep-switch">
          {switches.enabled
            ? t('deepResearchDashboard.switches.on')
            : t('deepResearchDashboard.switches.off')}
        </Badge>
        <Link
          href={ROUTES.RESEARCH_GOVERNANCE}
          className="text-primary text-sm underline"
          data-testid="deep-switch-edit"
        >
          {t('deepResearchDashboard.switches.edit')}
        </Link>
      </div>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <DeepDashboardStat
          label={t('deepResearchDashboard.switches.jobsToday')}
          value={`${String(switches.jobsToday)} / ${String(switches.platformJobsPerDay)}`}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.switches.monthSpend')}
          value={formatEstimatedUsd(switches.monthCostMicroUsd, locale)}
          hint={
            switches.platformMonthlyBudgetMicroUsd === null
              ? t('deepResearchDashboard.switches.noMonthCap')
              : t('deepResearchDashboard.switches.monthCap', {
                  cap: formatEstimatedUsd(switches.platformMonthlyBudgetMicroUsd, locale),
                })
          }
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.queue.title')}
          value={`${String(queue.queued)} / ${String(queue.running)} / ${String(queue.writing)}`}
          hint={t('deepResearchDashboard.queue.legend')}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.queue.oldestWait')}
          value={
            queue.oldestQueuedWaitSeconds === null
              ? t('deepResearchDashboard.queue.nothingWaiting')
              : formatDashboardWait(queue.oldestQueuedWaitSeconds, locale)
          }
        />
      </dl>
    </section>
  );
}
