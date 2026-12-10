import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import type { WatchdogTopListProps } from '@/types/watchdog-explorer.types';
import { getWatchdogFacetLabel } from '@/utilities/watchdog-explorer-format.utility';

/** A top-N list; each value is a button that opens the events filtered to it. */
export function WatchdogTopList({
  title,
  field,
  items,
  onPick,
  t,
}: WatchdogTopListProps): ReactElement {
  return (
    <section className="min-w-0" aria-label={title}>
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {t('adminWatchdog.explorer.insights.noData')}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.value} className="flex items-center gap-2 text-sm">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                dir="auto"
                onClick={() => onPick(field, item.value)}
                aria-label={t('adminWatchdog.explorer.insights.filterBy', {
                  value: getWatchdogFacetLabel(t, field, item.value),
                })}
                className="touch:min-h-11 h-auto min-h-6 min-w-0 flex-1 justify-start truncate px-1 text-start font-normal"
              >
                {getWatchdogFacetLabel(t, field, item.value)}
              </Button>
              <span className="text-muted-foreground tabular-nums">{item.count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
