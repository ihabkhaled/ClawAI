import type { ReactElement } from 'react';

import type { WatchdogExposurePanelProps } from '@/types/watchdog-operations.types';
import { formatDateTimeSafe } from '@/utilities';

/** What the last outside-in check of our own public host found. */
export function WatchdogExposurePanel({ exposure, t }: WatchdogExposurePanelProps): ReactElement {
  const title = t('adminWatchdog.operations.exposure.heading');
  const { hostname, report } = exposure;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      {hostname === null ? (
        <p className="text-sm">{t('adminWatchdog.operations.exposure.notConfigured')}</p>
      ) : null}
      {hostname !== null && report === null ? (
        <p className="text-sm">{t('adminWatchdog.operations.exposure.notYet')}</p>
      ) : null}
      {hostname === null || report === null ? null : (
        <>
          <p className="text-muted-foreground text-sm break-words">
            {t('adminWatchdog.operations.exposure.checked', {
              host: hostname,
              time: formatDateTimeSafe(report.checkedAt),
            })}
          </p>
          <p className="text-sm break-words">
            {t('adminWatchdog.operations.exposure.openPorts', {
              ports: report.openPorts.join(', ') || '—',
            })}
          </p>
          {report.tls?.expiresAt ? (
            <p className="text-sm">
              {t('adminWatchdog.operations.exposure.certificate', {
                time: formatDateTimeSafe(report.tls.expiresAt),
              })}
            </p>
          ) : null}
          {report.inconclusive.length > 0 ? (
            <p className="text-sm font-medium">
              {t('adminWatchdog.operations.exposure.inconclusive')}
            </p>
          ) : null}
          {report.issues.length === 0 && report.inconclusive.length === 0 ? (
            <p className="text-sm">{t('adminWatchdog.operations.exposure.clean')}</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {report.issues.map((issue) => (
              <li
                key={issue.id}
                dir="auto"
                className="border-destructive/50 rounded-md border p-3 text-sm break-words"
              >
                {issue.summary}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
