import type { ReactElement } from 'react';

import type { WatchdogHeartbeatStripProps } from '@/types/security-watchdog.types';
import { formatDateTimeSafe } from '@/utilities';
import {
  getWatchdogHeartbeatDotClass,
  getWatchdogHeartbeatTextClass,
} from '@/utilities/watchdog-heartbeat-style.utility';

/**
 * One pill per watcher domain. The colour is never the only signal: the status word is always printed
 * beside the dot, so a reader who cannot tell green from red (or the dot's colour on a bad monitor) still
 * knows a watcher died.
 */
export function WatchdogHeartbeatStrip({ rows, t }: WatchdogHeartbeatStripProps): ReactElement {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('adminWatchdog.sections.heartbeats')}>
      {rows.map((row) => {
        const statusLabel = t(`adminWatchdog.heartbeats.status.${row.status}`);
        const lastSeenText =
          row.lastSeenAt === null
            ? t('adminWatchdog.heartbeats.never')
            : formatDateTimeSafe(row.lastSeenAt);
        return (
          <li
            key={row.domain}
            data-testid={`watchdog-heartbeat-${row.domain}`}
            className="border-border bg-card flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs"
            title={`${t(`adminWatchdog.heartbeats.domains.${row.domain}`)}: ${lastSeenText}`}
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${getWatchdogHeartbeatDotClass(row.status)}`}
              aria-hidden="true"
            />
            <span className="text-foreground font-semibold">
              {t(`adminWatchdog.heartbeats.domains.${row.domain}`)}
            </span>
            <span className={getWatchdogHeartbeatTextClass(row.status)}>{statusLabel}</span>
          </li>
        );
      })}
    </ul>
  );
}
