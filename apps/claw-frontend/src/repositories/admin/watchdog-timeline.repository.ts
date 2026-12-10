import { WATCHDOG_TIMELINE_PAGE_SIZE } from '../../constants/watchdog-timeline.constants';
import type { WatchdogTimelinePage } from '../../types/watchdog-timeline.types';

import { listWatchdogEvents, searchWatchdogAlerts } from './security-watchdog.repository';

/**
 * One page of each list about an address, newest first. `source` on events is exact; the alert search
 * only matches text, so the caller drops alerts of longer addresses. Acknowledged and grouped alerts
 * are part of what happened, so both are asked for.
 */
export async function getWatchdogTimelinePage(
  address: string,
  page: number,
): Promise<WatchdogTimelinePage> {
  const paging = { order: 'desc', page, pageSize: WATCHDOG_TIMELINE_PAGE_SIZE };
  const [events, alerts] = await Promise.all([
    listWatchdogEvents({ ...paging, source: address, sort: 'detectedAt' }),
    searchWatchdogAlerts({
      ...paging,
      q: `source:"${address}"`,
      sort: 'createdAt',
      acknowledged: 'all',
      noise: 'all',
    }),
  ]);
  return { events, alerts };
}
