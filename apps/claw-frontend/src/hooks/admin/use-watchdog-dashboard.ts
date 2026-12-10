import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import {
  WATCHDOG_INSIGHTS_POLL_MS,
  WATCHDOG_INSIGHTS_WINDOW_PARAM,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { getWatchdogDashboard } from '@/repositories/admin/watchdog-dashboard.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogDashboardView } from '@/types/watchdog-dashboard.types';
import type { WatchdogUrlParams } from '@/types/watchdog-explorer.types';
import { parseWatchdogInsightsWindow } from '@/utilities/watchdog-explorer-url.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The dashboard for the window in the URL. A failed refresh shows the error, never old numbers. */
export function useWatchdogDashboard({ params, update }: WatchdogUrlParams): WatchdogDashboardView {
  const windowKey = useMemo(() => parseWatchdogInsightsWindow(params), [params]);
  const result = useQuery({
    queryKey: queryKeys.watchdogDashboard.window(windowKey),
    queryFn: () => getWatchdogDashboard(windowKey),
    refetchInterval: WATCHDOG_INSIGHTS_POLL_MS,
  });
  const setWindow = useCallback(
    (next: WatchdogInsightsWindow) => update((p) => p.set(WATCHDOG_INSIGHTS_WINDOW_PARAM, next)),
    [update],
  );
  return {
    window: windowKey,
    setWindow,
    data: result.isError ? null : (result.data ?? null),
    isLoading: result.isLoading,
    error: resolveWatchdogLoadError(result.error),
    retry: () => void result.refetch(),
  };
}
