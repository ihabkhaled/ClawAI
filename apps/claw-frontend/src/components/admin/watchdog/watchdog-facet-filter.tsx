import type { ReactElement } from 'react';

import { Checkbox } from '@/components/ui/checkbox';
import { WATCHDOG_FACET_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import type { WatchdogFacetFilterProps } from '@/types/watchdog-explorer.types';

/** A multi-select as a native disclosure: keyboard operable, no portal, grows in the page on a phone. */
export function WatchdogFacetFilter({
  field,
  values,
  selected,
  labelOf,
  onToggle,
  t,
}: WatchdogFacetFilterProps): ReactElement {
  const title = t(WATCHDOG_FACET_LABEL_KEYS[field]);
  const options = [
    // A blank value (old events with no kind) cannot be filtered on: ticking it did nothing.
    ...values.filter((entry) => entry.value !== ''),
    ...selected
      .filter((value) => !values.some((entry) => entry.value === value))
      .map((value) => ({ value, count: 0 })),
  ];
  return (
    <details
      className="border-border bg-card rounded-md border"
      data-testid={`watchdog-filter-${field}`}
    >
      <summary className="touch:min-h-11 flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm font-medium">
        {title}
        {selected.length > 0 ? (
          <span className="text-muted-foreground text-xs">
            {t('adminWatchdog.explorer.table.selected', { count: selected.length })}
          </span>
        ) : null}
      </summary>
      <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto px-3 pb-2">
        {options.length === 0 ? (
          <li className="text-muted-foreground text-xs">
            {t('adminWatchdog.explorer.table.noValues')}
          </li>
        ) : null}
        {options.map((option) => {
          const id = `watchdog-${field}-${option.value}`;
          return (
            <li key={option.value} className="flex items-center gap-2 text-sm">
              <Checkbox
                id={id}
                className="h-6 w-6"
                checked={selected.includes(option.value)}
                onCheckedChange={() => onToggle(field, option.value)}
              />
              <label htmlFor={id} dir="auto" className="min-w-0 flex-1 break-words">
                {labelOf(option.value)}
              </label>
              <span className="text-muted-foreground text-xs tabular-nums">{option.count}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
