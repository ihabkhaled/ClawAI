import { ShieldAlert } from 'lucide-react';
import type { ReactElement } from 'react';

import type { WatchdogNotMonitoringNoticeProps } from '@/types/security-watchdog.types';

/**
 * Replaces "all clear" when any watcher is idle, silenced or unknown: no alerts from a watcher that is not
 * watching means nothing, so each such domain is named with the service's own reason.
 */
export function WatchdogNotMonitoringNotice({
  rows,
  hasAlerts,
  t,
}: WatchdogNotMonitoringNoticeProps): ReactElement {
  return (
    <div
      role="status"
      data-testid="watchdog-not-monitoring"
      className="border-warning/40 bg-warning/10 flex flex-col gap-2 rounded-lg border p-4"
    >
      <div className="flex items-center gap-2">
        <ShieldAlert className="text-warning h-5 w-5 shrink-0" aria-hidden="true" />
        <h3 className="text-foreground font-semibold">
          {t(
            hasAlerts
              ? 'adminWatchdog.alerts.someNotMonitoring'
              : 'adminWatchdog.alerts.noneButNotMonitored',
          )}
        </h3>
      </div>
      <ul className="flex flex-col gap-1 text-sm">
        {rows.map((row) => (
          <li key={row.domain} dir="auto">
            {t('adminWatchdog.alerts.notMonitoringLine', {
              domain: t(`adminWatchdog.heartbeats.domains.${row.domain}`),
              message:
                row.message === ''
                  ? t(`adminWatchdog.heartbeats.status.${row.status}`)
                  : row.message,
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}
