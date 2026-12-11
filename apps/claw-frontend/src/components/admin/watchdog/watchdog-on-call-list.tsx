import Link from 'next/link';
import type { ReactElement } from 'react';

import { WatchdogOnCallCard } from '@/components/admin/watchdog/watchdog-on-call-card';
import { ROUTES } from '@/constants/routes.constants';
import type { WatchdogOnCallListProps } from '@/types/watchdog-operations.types';
import { formatDateTimeSafe } from '@/utilities';

/** Only what needs a person now. */
export function WatchdogOnCallList({
  data,
  acknowledgingId,
  onAcknowledge,
  t,
}: WatchdogOnCallListProps): ReactElement {
  const title = t('adminWatchdog.operations.onCall.heading');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.operations.onCall.description')}
      </p>
      {data.alerts.length === 0 ? (
        <p className="border-border rounded-md border p-3 text-sm">
          {t('adminWatchdog.operations.onCall.nothing')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.alerts.map((alert) => (
            <WatchdogOnCallCard
              key={alert.id}
              alert={alert}
              isAcknowledging={acknowledgingId === alert.id}
              onAcknowledge={onAcknowledge}
              t={t}
            />
          ))}
        </ul>
      )}
      {data.total > data.alerts.length ? (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.operations.onCall.more', {
            shown: data.alerts.length,
            total: data.total,
          })}
        </p>
      ) : null}
      {data.lastDeployment === null ? null : (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.operations.onCall.lastDeployment', {
            time: formatDateTimeSafe(data.lastDeployment.at),
          })}
        </p>
      )}
      <Link
        href={ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS}
        className="text-primary touch:min-h-11 inline-flex items-center self-start text-sm underline"
      >
        {t('adminWatchdog.operations.onCall.allAlerts')}
      </Link>
    </section>
  );
}
