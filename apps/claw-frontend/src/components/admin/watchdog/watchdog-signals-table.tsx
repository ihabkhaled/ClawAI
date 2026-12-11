import type { ReactElement } from 'react';

import { WatchdogAddressLink } from '@/components/admin/watchdog/watchdog-address-link';
import { DataTable } from '@/components/common/data-table';
import type { WatchdogSignalRow, WatchdogSignalsTableProps } from '@/types/watchdog-signals.types';

/** One signal: what it is, its state if it has one, and its rows. */
export function WatchdogSignalsTable({ section, t }: WatchdogSignalsTableProps): ReactElement {
  const title = t(`adminWatchdog.signals.sections.${section.id}.title`);
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm">
        {t(`adminWatchdog.signals.sections.${section.id}.description`)}
      </p>
      {section.note === undefined ? null : (
        <p role="status" className="text-muted-foreground text-sm break-words">
          {section.note}
        </p>
      )}
      <DataTable
        data={section.rows}
        caption={title}
        keyExtractor={(row) => row.key}
        emptyMessage={t('adminWatchdog.signals.empty')}
        columns={section.columns.map((column, index) => ({
          key: column,
          header: t(`adminWatchdog.signals.columns.${column}`),
          render: (row: WatchdogSignalRow) => {
            const cell = row.cells.at(index);
            return cell?.address === undefined ? (
              <span className="break-all">{cell?.text}</span>
            ) : (
              <WatchdogAddressLink address={cell.address} fallback={cell.text} />
            );
          },
        }))}
      />
    </section>
  );
}
