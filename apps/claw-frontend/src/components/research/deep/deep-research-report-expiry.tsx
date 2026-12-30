import type { DeepResearchReportExpiryProps } from '@/types/deep-research-jobs.types';
import { formatDashboardDate } from '@/utilities/deep-research-dashboard.utility';

/** How long the report stays: the day it is deleted, or that it has no automatic expiry. */
export function DeepResearchReportExpiry({
  t,
  locale,
  reportExpiresAt,
  reportNeverExpires,
}: DeepResearchReportExpiryProps): React.ReactElement | null {
  if (reportNeverExpires !== true && reportExpiresAt === undefined) {
    return null;
  }
  return (
    <p className="text-muted-foreground text-xs" data-testid="deep-report-expiry">
      {reportExpiresAt === undefined
        ? t('deepResearchJobs.detail.noExpiry')
        : t('deepResearchJobs.detail.keptUntil', {
            date: formatDashboardDate(reportExpiresAt, locale),
          })}
    </p>
  );
}
