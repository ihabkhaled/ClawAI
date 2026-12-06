import { useCallback, useMemo } from 'react';

import { WATCHDOG_HEARTBEAT_VIEW_PARAM } from '@/constants/watchdog-explorer.constants';
import type { WatchdogHeartbeatView } from '@/enums/watchdog-heartbeat-view.enum';
import { useWatchdogEventsTable } from '@/hooks/admin/use-watchdog-events-table';
import { useWatchdogHistoryTable } from '@/hooks/admin/use-watchdog-history-table';
import { useWatchdogInsights } from '@/hooks/admin/use-watchdog-insights';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import type { WatchdogExplorerController } from '@/types/watchdog-explorer.types';
import { parseWatchdogHeartbeatView } from '@/utilities/watchdog-explorer-url.utility';

/** Heartbeat history + events explorer + insights, all driven by one shared URL. */
export function useWatchdogExplorer(): WatchdogExplorerController {
  const url = useWatchdogUrlParams();
  const view = useMemo(() => parseWatchdogHeartbeatView(url.params), [url.params]);
  const { update } = url;
  const setView = useCallback(
    (next: WatchdogHeartbeatView) => update((p) => p.set(WATCHDOG_HEARTBEAT_VIEW_PARAM, next)),
    [update],
  );
  return {
    heartbeatView: { view, setView },
    history: useWatchdogHistoryTable(url),
    events: useWatchdogEventsTable(url),
    insights: useWatchdogInsights(url),
  };
}
