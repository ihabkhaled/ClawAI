'use client';

import type { ReactElement } from 'react';

import { WatchdogOverviewAlerts } from '@/components/admin/watchdog/watchdog-overview-alerts';
import { WatchdogOverviewOutcomes } from '@/components/admin/watchdog/watchdog-overview-outcomes';
import { WatchdogOverviewReport } from '@/components/admin/watchdog/watchdog-overview-report';
import { WatchdogOverviewVerdicts } from '@/components/admin/watchdog/watchdog-overview-verdicts';
import { WatchdogOverviewWatchers } from '@/components/admin/watchdog/watchdog-overview-watchers';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { useWatchdogOverview } from '@/hooks/admin/use-watchdog-overview';

/** `/admin/security/watchdog` — the overview; the lists live on their own sub-routes. */
export default function AdminSecurityWatchdogPage(): ReactElement {
  const overview = useWatchdogOverview();
  const { t } = overview;
  if (overview.isRedirecting) {
    return <LoadingSpinner label={t('adminWatchdog.explorer.table.loading')} />;
  }
  return (
    <div className="flex flex-col gap-6">
      <WatchdogOverviewWatchers overview={overview} t={t} />
      <WatchdogOverviewOutcomes overview={overview} t={t} />
      <WatchdogOverviewVerdicts overview={overview} t={t} />
      <WatchdogOverviewAlerts overview={overview} t={t} />
      <WatchdogOverviewReport overview={overview} t={t} />
    </div>
  );
}
