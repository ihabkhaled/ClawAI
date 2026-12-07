import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import type { WatchdogOverviewSectionProps } from '@/types/watchdog-explorer.types';
import { getWatchdogNotMonitoringRows } from '@/utilities/watchdog-heartbeat.utility';

/** The number of open alerts. "All quiet" is said only when every watcher is known to be watching. */
export function WatchdogOverviewAlerts({
  overview,
  t,
}: WatchdogOverviewSectionProps): ReactElement {
  const { openAlerts, heartbeats } = overview;
  const unverified = heartbeats.isLoading || heartbeats.isError;
  const allWatching = !unverified && getWatchdogNotMonitoringRows(heartbeats.rows).length === 0;
  let body: ReactElement;
  if (openAlerts.isError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={t('adminWatchdog.alerts.loadFailed')}
        action={
          <Button variant="outline" onClick={openAlerts.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else if (openAlerts.count === null) {
    body = <LoadingSpinner label={t('adminWatchdog.alerts.loading')} />;
  } else {
    body = (
      <div className="flex flex-col gap-1">
        <p className="text-2xl font-bold tabular-nums" data-testid="watchdog-open-alerts">
          {t('adminWatchdog.pages.overview.openAlertsCount', { count: openAlerts.count })}
        </p>
        {openAlerts.count === 0 && (allWatching || unverified) ? (
          <p className="text-muted-foreground text-sm">
            {t(
              unverified
                ? 'adminWatchdog.alerts.emptyUnverified'
                : 'adminWatchdog.alerts.emptyDescription',
            )}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="watchdog-overview-alerts">
      <h2 id="watchdog-overview-alerts" className="text-lg font-semibold">
        {t('adminWatchdog.sections.alerts')}
      </h2>
      {body}
      <Link
        href={ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS}
        className="text-primary touch:min-h-11 inline-flex items-center self-start text-sm underline"
      >
        {t('adminWatchdog.pages.overview.viewAlerts')}
      </Link>
    </section>
  );
}
