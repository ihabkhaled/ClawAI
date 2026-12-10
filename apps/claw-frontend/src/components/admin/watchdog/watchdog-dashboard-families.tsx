import type { ReactElement } from 'react';

import type { WatchdogDashboardFamiliesProps } from '@/types/watchdog-dashboard.types';
import { formatDateTimeSafe } from '@/utilities';
import { buildWatchdogFamilyRows } from '@/utilities/watchdog-dashboard.utility';
import { getWatchdogFamilyTitle } from '@/utilities/watchdog-family-title.utility';

/**
 * One small CSS bar chart per attack family, so a family is told apart by its name and never by a
 * colour. The busy buckets are also listed as text for a screen reader.
 */
export function WatchdogDashboardFamilies({
  families,
  t,
}: WatchdogDashboardFamiliesProps): ReactElement {
  const title = t('adminWatchdog.dashboard.families.title');
  const rows = buildWatchdogFamilyRows(families);
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.dashboard.families.description')}
      </p>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.dashboard.families.empty')}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((row) => (
            <li key={row.name} className="min-w-0" data-testid="watchdog-dashboard-family">
              <figure className="flex flex-col gap-1">
                <figcaption className="flex flex-wrap justify-between gap-x-2 text-sm">
                  <span dir="auto" className="font-medium break-all">
                    {getWatchdogFamilyTitle(t, row.name)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {t('adminWatchdog.dashboard.families.total', { count: row.total })}
                  </span>
                </figcaption>
                <div
                  aria-hidden="true"
                  className="border-border flex h-16 items-end gap-px overflow-hidden rounded-md border p-1"
                >
                  {row.points.map((point) => (
                    <div
                      key={point.bucketStart}
                      className="bg-primary min-w-0 flex-1"
                      style={{ height: `${point.percent}%` }}
                      title={t('adminWatchdog.dashboard.families.bucket', {
                        time: formatDateTimeSafe(point.bucketStart),
                        count: point.count,
                      })}
                    />
                  ))}
                </div>
                <ul className="sr-only">
                  {row.points
                    .filter((point) => point.count > 0)
                    .map((point) => (
                      <li key={point.bucketStart}>
                        {t('adminWatchdog.dashboard.families.bucket', {
                          time: formatDateTimeSafe(point.bucketStart),
                          count: point.count,
                        })}
                      </li>
                    ))}
                </ul>
              </figure>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
