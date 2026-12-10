import type { ReactElement } from 'react';

import { WatchdogEventRow } from '@/components/admin/watchdog/watchdog-event-row';
import { WatchdogGlossaryLink } from '@/components/admin/watchdog/watchdog-glossary-link';
import { WatchdogSortHeader } from '@/components/admin/watchdog/watchdog-sort-header';
import { WatchdogTableSection } from '@/components/admin/watchdog/watchdog-table-section';
import { WATCHDOG_TABLE_CLASSES } from '@/constants/watchdog-explorer.constants';
import { WatchdogSortField } from '@/enums/watchdog-sort-field.enum';
import type { WatchdogEventsTableProps } from '@/types/watchdog-explorer.types';
import { getWatchdogAriaSort } from '@/utilities/watchdog-aria-sort.utility';

/** The events explorer: a table on a desktop, one stacked card per event on a phone. */
export function WatchdogEventsTable({ view, t }: WatchdogEventsTableProps): ReactElement {
  const { state, controls } = view;
  const th = 'px-3 py-2 text-start text-xs font-semibold';
  return (
    <WatchdogTableSection
      title={t('adminWatchdog.explorer.events.title')}
      description={t('adminWatchdog.explorer.events.description')}
      view={view}
      t={t}
    >
      <table className={WATCHDOG_TABLE_CLASSES.table}>
        <caption className="sr-only">{t('adminWatchdog.explorer.events.title')}</caption>
        <thead className={WATCHDOG_TABLE_CLASSES.head}>
          <tr className="border-border border-b">
            <th
              scope="col"
              className={th}
              aria-sort={getWatchdogAriaSort(
                state.sort === WatchdogSortField.DETECTED_AT,
                state.order,
              )}
            >
              <WatchdogSortHeader
                label={t('adminWatchdog.explorer.col.time')}
                field={WatchdogSortField.DETECTED_AT}
                state={state}
                onSort={controls.setSort}
                t={t}
              />
            </th>
            <th
              scope="col"
              className={th}
              aria-sort={getWatchdogAriaSort(
                state.sort === WatchdogSortField.SEVERITY,
                state.order,
              )}
            >
              <WatchdogSortHeader
                label={t('adminWatchdog.explorer.col.severity')}
                field={WatchdogSortField.SEVERITY}
                state={state}
                onSort={controls.setSort}
                t={t}
              />
            </th>
            <th scope="col" className={th}>
              <span className="inline-flex items-center gap-1">
                {t('adminWatchdog.pages.facet.verdict')}
                <WatchdogGlossaryLink label={t('adminWatchdog.pages.facet.verdict')} t={t} />
              </span>
            </th>
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.domain')}
            </th>
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.source')}
            </th>
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.kind')}
            </th>
            <th scope="col" className={th}>
              {t('adminWatchdog.explorer.col.summary')}
            </th>
          </tr>
        </thead>
        <tbody className={WATCHDOG_TABLE_CLASSES.body}>
          {view.rows.map((event) => (
            <WatchdogEventRow
              key={event.id}
              event={event}
              isExpanded={view.expandedId === event.id}
              onToggle={view.toggleExpanded}
              t={t}
            />
          ))}
        </tbody>
      </table>
    </WatchdogTableSection>
  );
}
