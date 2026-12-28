import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { WatchdogDashboardAddress } from '@/components/admin/watchdog/watchdog-dashboard-address';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { ROUTES } from '@/constants/routes.constants';
import type { WatchdogDashboardAttentionProps } from '@/types/watchdog-dashboard.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** The things a person has to look at. Their text can come from an attacker: plain text only. */
export function WatchdogDashboardAttention({
  items,
  t,
}: WatchdogDashboardAttentionProps): ReactElement {
  const title = t('adminWatchdog.dashboard.attention.title');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.dashboard.attention.description')}
      </p>
      {items.length === 0 ? (
        <p className="border-border rounded-md border p-3 text-sm">
          {t('adminWatchdog.dashboard.attention.empty')}{' '}
          <Link href={ROUTES.ADMIN_SECURITY_WATCHDOG_HEARTBEATS} className="text-primary underline">
            {t('adminWatchdog.dashboard.attention.checkWatchers')}
          </Link>
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="border-destructive/50 flex min-w-0 gap-2 rounded-md border p-3"
                data-testid="watchdog-dashboard-attention-item"
              >
                <AlertTriangle aria-hidden="true" className="text-destructive size-4 shrink-0" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p dir="auto" className="text-sm font-medium break-words">
                    {item.explanation}
                  </p>
                  <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
                    <span className="break-words">{getWatchdogKindTitle(t, item.kind)}</span>
                    <WatchdogOutcomePill outcome={item.outcome} kind={item.kind} t={t} />
                    {item.source !== null && (
                      <WatchdogDashboardAddress source={item.source} t={t} />
                    )}
                    <span>
                      {t('adminWatchdog.dashboard.attention.lastSeen', {
                        time: formatDateTimeSafe(item.lastSeenAt),
                      })}
                    </span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <Link
            href={ROUTES.ADMIN_SECURITY_WATCHDOG_ALERTS}
            className="text-primary touch:min-h-11 inline-flex items-center self-start text-sm underline"
          >
            {t('adminWatchdog.dashboard.attention.openAlerts')}
          </Link>
        </>
      )}
    </section>
  );
}
