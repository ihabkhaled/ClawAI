import type { ReactElement } from 'react';

import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogHeartbeatStripProps } from '@/types/security-watchdog.types';
import { formatDateTimeSafe, formatTimeAgo } from '@/utilities';
import {
  getWatchdogHeartbeatDotClass,
  getWatchdogHeartbeatTextClass,
} from '@/utilities/watchdog-heartbeat-style.utility';

/**
 * One card per watcher domain. The colour is never the only signal: the status word is always printed
 * beside the dot. An active watcher shows how long ago it last reported; an idle or silenced one shows the
 * service's own sentence and reason code, so the operator learns WHY it is not watching.
 */
export function WatchdogHeartbeatStrip({ rows, t }: WatchdogHeartbeatStripProps): ReactElement {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('adminWatchdog.sections.heartbeats')}>
      {rows.map((row) => {
        const domainLabel = t(`adminWatchdog.heartbeats.domains.${row.domain}`);
        const statusLabel = t(`adminWatchdog.heartbeats.status.${row.status}`);
        const lastSeenText =
          row.lastHeartbeatAt === null
            ? t('adminWatchdog.heartbeats.never')
            : formatDateTimeSafe(row.lastHeartbeatAt);
        const isActive = row.status === WatchdogHeartbeatStatus.ACTIVE;
        let detail = '';
        if (isActive && row.lastHeartbeatAt !== null) {
          detail = t('adminWatchdog.heartbeats.lastHeartbeat', {
            time: formatTimeAgo(row.lastHeartbeatAt),
          });
        } else if (!isActive) {
          detail = row.message;
        }
        return (
          <li
            key={row.domain}
            data-testid={`watchdog-heartbeat-${row.domain}`}
            className="border-border bg-card flex max-w-xs flex-col gap-1 rounded-lg border px-3 py-1.5 text-xs"
            title={`${domainLabel}: ${lastSeenText}`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${getWatchdogHeartbeatDotClass(row.status)}`}
                aria-hidden="true"
              />
              <span className="text-foreground font-semibold">{domainLabel}</span>
              <span className={getWatchdogHeartbeatTextClass(row.status)}>{statusLabel}</span>
            </div>
            {detail === '' ? null : (
              <p
                dir="auto"
                className="text-muted-foreground"
                data-testid="watchdog-heartbeat-detail"
              >
                {detail}
              </p>
            )}
            {!isActive && row.reason !== null ? (
              <p className="text-muted-foreground/70 font-mono">{row.reason}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
