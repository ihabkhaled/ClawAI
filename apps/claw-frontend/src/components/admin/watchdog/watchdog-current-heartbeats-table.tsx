import type { ReactElement } from 'react';

import { WatchdogSeverityPill } from '@/components/admin/watchdog/watchdog-severity-pill';
import { WATCHDOG_TABLE_CLASSES } from '@/constants/watchdog-explorer.constants';
import type { WatchdogCurrentHeartbeatsTableProps } from '@/types/watchdog-explorer.types';
import { formatDateTimeSafe } from '@/utilities';
import {
  getWatchdogHeartbeatDotClass,
  getWatchdogHeartbeatTextClass,
} from '@/utilities/watchdog-heartbeat-style.utility';

/** Current state per watcher. The status word is printed next to the dot: colour is never the only signal. */
export function WatchdogCurrentHeartbeatsTable({
  rows,
  t,
}: WatchdogCurrentHeartbeatsTableProps): ReactElement {
  const th = 'px-3 py-2 text-start text-xs font-semibold';
  const cell = WATCHDOG_TABLE_CLASSES.cell;
  return (
    <table className={WATCHDOG_TABLE_CLASSES.table} data-testid="watchdog-current-table">
      <caption className="sr-only">{t('adminWatchdog.sections.heartbeats')}</caption>
      <thead className={WATCHDOG_TABLE_CLASSES.head}>
        <tr className="border-border border-b">
          <th scope="col" className={th}>
            {t('adminWatchdog.explorer.col.domain')}
          </th>
          <th scope="col" className={th}>
            {t('adminWatchdog.explorer.col.status')}
          </th>
          <th scope="col" className={th}>
            {t('adminWatchdog.explorer.col.severity')}
          </th>
          <th scope="col" className={th}>
            {t('adminWatchdog.explorer.col.last')}
          </th>
          <th scope="col" className={th}>
            {t('adminWatchdog.explorer.col.reason')}
          </th>
          <th scope="col" className={th}>
            {t('adminWatchdog.explorer.col.message')}
          </th>
        </tr>
      </thead>
      <tbody className={WATCHDOG_TABLE_CLASSES.body}>
        {rows.map((row) => (
          <tr
            key={row.domain}
            className={WATCHDOG_TABLE_CLASSES.row}
            data-testid={`watchdog-heartbeat-${row.domain}`}
          >
            <td
              className={`${cell} font-semibold`}
              data-label={t('adminWatchdog.explorer.col.domain')}
            >
              {t(`adminWatchdog.heartbeats.domains.${row.domain}`)}
            </td>
            <td className={cell} data-label={t('adminWatchdog.explorer.col.status')}>
              <span className="inline-flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${getWatchdogHeartbeatDotClass(row.status)}`}
                  aria-hidden="true"
                />
                <span className={getWatchdogHeartbeatTextClass(row.status)}>
                  {t(`adminWatchdog.heartbeats.status.${row.status}`)}
                </span>
              </span>
            </td>
            <td className={cell} data-label={t('adminWatchdog.explorer.col.severity')}>
              {row.severity === null ? '—' : <WatchdogSeverityPill severity={row.severity} t={t} />}
            </td>
            <td className={cell} data-label={t('adminWatchdog.explorer.col.last')}>
              {row.lastHeartbeatAt === null
                ? t('adminWatchdog.heartbeats.never')
                : formatDateTimeSafe(row.lastHeartbeatAt)}
              {row.intervalSeconds === null ? null : (
                <span className="text-muted-foreground ms-2 text-xs">
                  {t('adminWatchdog.explorer.table.interval', { seconds: row.intervalSeconds })}
                </span>
              )}
            </td>
            <td
              className={`${cell} font-mono text-xs break-all`}
              data-label={t('adminWatchdog.explorer.col.reason')}
            >
              {row.reason ?? '—'}
            </td>
            <td
              className={`${cell} break-words`}
              data-label={t('adminWatchdog.explorer.col.message')}
              dir="auto"
            >
              {row.message === '' ? '—' : row.message}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
