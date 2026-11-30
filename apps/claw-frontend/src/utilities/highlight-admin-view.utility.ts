import type { HighlightAdminOverview } from '@claw/shared-types';

import type { TranslateFunction } from '@/types';
import { formatMicroUsd } from '@/utilities/credit.utility';
import { formatBytes } from '@/utilities/format-bytes.utility';

export function adminHighlightOverviewCards(
  overview: HighlightAdminOverview,
  t: TranslateFunction,
  locale: string,
): Array<{ labelKey: string; value: string }> {
  return [
    { labelKey: 'highlights.admin.activeJobs', value: String(overview.activeJobs) },
    { labelKey: 'highlights.admin.queuedJobs', value: String(overview.queuedJobs) },
    { labelKey: 'highlights.admin.jobsDay', value: String(overview.jobsLast24Hours) },
    { labelKey: 'highlights.admin.failedDay', value: String(overview.failedLast24Hours) },
    {
      labelKey: 'highlights.admin.diskUsed',
      value: `${formatBytes(overview.diskUsedBytes)} / ${formatBytes(overview.diskBudgetBytes)}`,
    },
    {
      labelKey: 'highlights.admin.freeDisk',
      value:
        overview.freeDiskBytes === null
          ? t('highlights.admin.notMeasured')
          : formatBytes(overview.freeDiskBytes),
    },
    {
      labelKey: 'highlights.admin.youtubeInserts',
      value: `${String(overview.youtubeInsertsToday)} / ${String(overview.youtubeDailyInsertCap)}`,
    },
    {
      labelKey: 'highlights.admin.providerCost',
      value: formatMicroUsd(overview.providerCostTodayMicroUsd, locale),
    },
    ...(overview.freeProviderCostTodayMicroUsd === undefined
      ? []
      : [
          {
            labelKey: 'featureAccess.highlightAdmin.freeCostToday',
            value: formatMicroUsd(overview.freeProviderCostTodayMicroUsd, locale),
          },
        ]),
  ];
}
