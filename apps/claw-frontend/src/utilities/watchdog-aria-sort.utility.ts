import type { AriaAttributes } from 'react';

import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';

/** The `aria-sort` value of a column header. */
export function getWatchdogAriaSort(
  isActive: boolean,
  order: WatchdogSortOrder,
): AriaAttributes['aria-sort'] {
  if (!isActive) {
    return 'none';
  }
  return order === WatchdogSortOrder.ASC ? 'ascending' : 'descending';
}
