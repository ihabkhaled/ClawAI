import type { ReactElement } from 'react';

import type { WatchdogDeploymentsProps } from '@/types/watchdog-operations.types';
import { formatDateTimeSafe } from '@/utilities';

/** Recent deployments with the new alerts in the hour before and after each. */
export function WatchdogDeployments({ deployments, t }: WatchdogDeploymentsProps): ReactElement {
  const title = t('adminWatchdog.operations.deployments.heading');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      {deployments.length === 0 ? (
        <p className="text-sm">{t('adminWatchdog.operations.deployments.none')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {deployments.map((deployment) => (
            <li key={deployment.at} className="border-border rounded-md border p-3">
              <p className="text-sm font-medium">
                {formatDateTimeSafe(deployment.at)}
                {' · '}
                <span dir="ltr" className="font-mono">
                  {deployment.sha.slice(0, 8)}
                </span>
              </p>
              <p className="text-sm">
                {t('adminWatchdog.operations.deployments.alerts', {
                  before: deployment.alertsHourBefore,
                  after: deployment.alertsHourAfter,
                })}
              </p>
              <p className="text-muted-foreground text-xs break-words">
                {t('adminWatchdog.operations.deployments.services', {
                  services: deployment.services.join(', ') || '—',
                })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
