import { DeepDashboardStat } from '@/components/research/deep-dashboard/deep-dashboard-stat';
import type { DeepDashboardSectionProps } from '@/types/deep-research-dashboard.types';
import { formatDashboardShare } from '@/utilities/deep-research-dashboard.utility';
import { formatEstimatedUsd } from '@/utilities/research-governance.utility';

/** K1-K3, the partial and failed shares, vendor spend against its cap, and refunds. */
export function DeepDashboardMeasures({
  overview,
  t,
  locale,
}: DeepDashboardSectionProps): React.ReactElement {
  const { measures, jobs, spend, refunds } = overview;
  const cap = spend.vendorToday.capMicroUsd;
  return (
    <section aria-labelledby="deep-dashboard-measures" className="flex flex-col gap-3">
      <h2 id="deep-dashboard-measures" className="text-base font-semibold">
        {t('deepResearchDashboard.measures.title')}
      </h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <DeepDashboardStat
          label={t('deepResearchDashboard.measures.k1')}
          value={formatDashboardShare(measures.k1PageSuccess, locale)}
          hint={t('deepResearchDashboard.measures.pagesLine', {
            read: measures.pagesRead,
            attempted: measures.pagesAttempted,
          })}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.measures.k2')}
          value={formatDashboardShare(measures.k2SearchSuccess, locale)}
          hint={t('deepResearchDashboard.measures.searchesLine', {
            answered: measures.searchesAnswered,
            sent: measures.searchesSent,
          })}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.measures.k3')}
          value={formatDashboardShare(overview.measures.k3JobSuccess, locale)}
          hint={t('deepResearchDashboard.jobs.total', { total: jobs.total })}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.jobs.partialShare')}
          value={formatDashboardShare(jobs.partialShare, locale)}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.jobs.failedShare')}
          value={formatDashboardShare(jobs.failedShare, locale)}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.spend.vendorToday')}
          value={formatEstimatedUsd(spend.vendorToday.spentMicroUsd, locale)}
          hint={
            cap === null
              ? t('deepResearchDashboard.spend.capUnknown')
              : t('deepResearchDashboard.spend.capLine', { cap: formatEstimatedUsd(cap, locale) })
          }
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.spend.windowCost')}
          value={formatEstimatedUsd(spend.windowCostMicroUsd, locale)}
          hint={t('deepResearchDashboard.spend.windowVendorCost', {
            amount: formatEstimatedUsd(spend.windowVendorCostMicroUsd, locale),
          })}
        />
        <DeepDashboardStat
          label={t('deepResearchDashboard.refunds.title')}
          value={String(refunds.jobs)}
          hint={t('deepResearchDashboard.refunds.paidLine', {
            paid: refunds.paidJobs,
            amount: formatEstimatedUsd(refunds.paidValueMicroUsd, locale),
          })}
        />
      </div>
    </section>
  );
}
