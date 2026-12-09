import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import type { WatchdogSortHeaderProps } from '@/types/watchdog-explorer.types';

/** A column title that sorts: a real button, with the direction spoken (`aria-sort` on the `<th>` is set by the caller). */
export function WatchdogSortHeader({
  label,
  field,
  state,
  onSort,
  t,
}: WatchdogSortHeaderProps): ReactElement {
  const isActive = state.sort === field;
  const activeIcon = state.order === WatchdogSortOrder.ASC ? ArrowUp : ArrowDown;
  const Icon = isActive ? activeIcon : ArrowUpDown;
  const direction = !isActive
    ? ''
    : t(
        state.order === WatchdogSortOrder.ASC
          ? 'adminWatchdog.explorer.table.sortedAsc'
          : 'adminWatchdog.explorer.table.sortedDesc',
      );
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => onSort(field)}
      className="touch:min-h-11 h-auto gap-1 px-1 font-semibold"
      aria-label={direction === '' ? label : `${label}, ${direction}`}
    >
      {label}
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
    </Button>
  );
}
