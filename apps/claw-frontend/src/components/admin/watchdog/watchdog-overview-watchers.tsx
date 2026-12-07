import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { WatchdogNotMonitoringNotice } from '@/components/admin/watchdog/watchdog-not-monitoring-notice';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogOverviewSectionProps } from '@/types/watchdog-explorer.types';
import {
  getWatchdogHeartbeatDotClass,
  getWatchdogHeartbeatTextClass,
} from '@/utilities/watchdog-heartbeat-style.utility';
import { getWatchdogNotMonitoringRows } from '@/utilities/watchdog-heartbeat.utility';

/** The monitoring-gap notice and the heartbeat summary: how many watchers are in each state. */
export function WatchdogOverviewWatchers({
  overview,
  t,
}: WatchdogOverviewSectionProps): ReactElement {
  const { heartbeats, openAlerts } = overview;
  let body: ReactElement;
  if (heartbeats.isLoading) {
    body = <LoadingSpinner label={t('adminWatchdog.heartbeats.loading')} />;
  } else if (heartbeats.isError) {
    body = (
      <EmptyState
        icon={AlertTriangle}
        title={
          heartbeats.error === null
            ? t('adminWatchdog.heartbeats.loadFailed')
            : t(heartbeats.error.messageKey)
        }
        description={
          heartbeats.error === null
            ? undefined
            : t('adminWatchdog.errors.detail', { detail: heartbeats.error.detail })
        }
        action={
          <Button variant="outline" onClick={heartbeats.retry}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  } else {
    const notMonitoring = getWatchdogNotMonitoringRows(heartbeats.rows);
    body = (
      <>
        {notMonitoring.length > 0 ? (
          <WatchdogNotMonitoringNotice
            rows={notMonitoring}
            hasAlerts={openAlerts.count !== 0}
            t={t}
          />
        ) : null}
        <ul className="flex flex-wrap gap-4" data-testid="watchdog-heartbeat-summary">
          {Object.values(WatchdogHeartbeatStatus).map((status) => (
            <li key={status} className="flex items-center gap-2 text-sm">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${getWatchdogHeartbeatDotClass(status)}`}
                aria-hidden="true"
              />
              <span className={getWatchdogHeartbeatTextClass(status)}>
                {t(`adminWatchdog.heartbeats.status.${status}`)}
              </span>
              <span className="font-semibold tabular-nums">
                {heartbeats.rows.filter((row) => row.status === status).length}
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="watchdog-overview-watchers">
      <h2 id="watchdog-overview-watchers" className="text-lg font-semibold">
        {t('adminWatchdog.sections.heartbeats')}
      </h2>
      {body}
      <Link
        href={ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS}
        className="text-primary touch:min-h-11 inline-flex items-center self-start text-sm underline"
      >
        {t('adminWatchdog.pages.overview.viewHeartbeats')}
      </Link>
    </section>
  );
}
