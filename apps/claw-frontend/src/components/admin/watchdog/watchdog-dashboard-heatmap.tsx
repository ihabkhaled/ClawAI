import type { ReactElement } from 'react';

import { WATCHDOG_HEAT_CLASSES } from '@/constants/watchdog-dashboard.constants';
import { cn } from '@/lib/utils';
import type { WatchdogDashboardHeatmapProps } from '@/types/watchdog-dashboard.types';
import { buildWatchdogHourCells } from '@/utilities/watchdog-dashboard.utility';

/** Attack requests per hour of the day. The count is written in each cell; the shade only helps. */
export function WatchdogDashboardHeatmap({
  hours,
  t,
}: WatchdogDashboardHeatmapProps): ReactElement {
  const title = t('adminWatchdog.dashboard.hours.title');
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.dashboard.hours.description')}
      </p>
      <ol dir="ltr" className="grid grid-cols-4 gap-1 sm:grid-cols-8 lg:grid-cols-12">
        {buildWatchdogHourCells(hours).map((cell) => {
          const label = t('adminWatchdog.dashboard.hours.cell', {
            hour: cell.hour,
            count: cell.count,
          });
          return (
            <li
              key={cell.hour}
              className={cn(
                'border-border flex min-w-0 flex-col items-center rounded-md border p-1',
                WATCHDOG_HEAT_CLASSES[cell.level],
              )}
              title={label}
              data-testid="watchdog-dashboard-hour"
            >
              <span aria-hidden="true" className="text-muted-foreground text-xs">
                {cell.hour}
              </span>
              <span aria-hidden="true" className="max-w-full truncate text-sm tabular-nums">
                {cell.count}
              </span>
              <span className="sr-only">{label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
