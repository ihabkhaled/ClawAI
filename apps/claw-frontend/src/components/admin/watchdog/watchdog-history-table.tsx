import type { ReactElement } from 'react';

import { WatchdogSeverityPill } from '@/components/admin/watchdog/watchdog-severity-pill';
import { WatchdogSortHeader } from '@/components/admin/watchdog/watchdog-sort-header';
import { WatchdogTableSection } from '@/components/admin/watchdog/watchdog-table-section';
import {
  WATCHDOG_STATE_LABEL_KEYS,
  WATCHDOG_TABLE_CLASSES,
} from '@/constants/watchdog-explorer.constants';
import { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import type { WatchdogHistoryTableProps } from '@/types/watchdog-explorer.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogAriaSort } from '@/utilities/watchdog-aria-sort.utility';
import {
  translateWatchdogMapped,
  translateWatchdogValue,
} from '@/utilities/watchdog-explorer-format.utility';

/** The heartbeat history: a row per state change plus a periodic sample, newest first by default. */
export function WatchdogHistoryTable({ view, t }: WatchdogHistoryTableProps): ReactElement {
  const { state, controls } = view;
  const th = 'px-3 py-2 text-start text-xs font-semibold';
  const cell = WATCHDOG_TABLE_CLASSES.cell;
  const sortable = (field: WatchdogSortField, labelKey: string): ReactElement => (
    <th
      scope="col"
      className={th}
      aria-sort={getWatchdogAriaSort(state.sort === field, state.order)}
    >
      <WatchdogSortHeader
        label={t(labelKey)}
        field={field}
        state={state}
        onSort={controls.setSort}
        t={t}
      />
    </th>
  );
  return (
    <WatchdogTableSection
      title={t('adminWatchdog.explorer.history.title')}
      description={t('adminWatchdog.explorer.history.description')}
      view={view}
      t={t}
    >
      <table className={WATCHDOG_TABLE_CLASSES.table}>
        <caption className="sr-only">{t('adminWatchdog.explorer.history.title')}</caption>
        <thead className={WATCHDOG_TABLE_CLASSES.head}>
          <tr className="border-border border-b">
            {sortable(WatchdogSortField.AT, 'adminWatchdog.explorer.col.time')}
            {sortable(WatchdogSortField.DOMAIN, 'adminWatchdog.explorer.col.domain')}
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.state')}
            </th>
            {sortable(WatchdogSortField.SEVERITY, 'adminWatchdog.explorer.col.severity')}
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.reason')}
            </th>
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.message')}
            </th>
          </tr>
        </thead>
        <tbody className={WATCHDOG_TABLE_CLASSES.body}>
          {view.rows.map((row) => (
            <tr
              key={row.id}
              className={WATCHDOG_TABLE_CLASSES.row}
              data-testid="watchdog-history-row"
            >
              <td className={cell} data-label={t('adminWatchdog.explorer.col.time')}>
                <time dateTime={row.at}>{formatDateTimeSafe(row.at)}</time>
              </td>
              <td className={cell} data-label={t('adminWatchdog.explorer.col.domain')}>
                {translateWatchdogValue(t, 'adminWatchdog.heartbeats.domains', row.domain)}
              </td>
              <td className={cell} data-label={t('adminWatchdog.explorer.col.state')}>
                {translateWatchdogMapped(t, WATCHDOG_STATE_LABEL_KEYS, row.state)}
              </td>
              <td className={cell} data-label={t('adminWatchdog.explorer.col.severity')}>
                <WatchdogSeverityPill severity={row.severity} t={t} />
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
                {row.message}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </WatchdogTableSection>
  );
}
