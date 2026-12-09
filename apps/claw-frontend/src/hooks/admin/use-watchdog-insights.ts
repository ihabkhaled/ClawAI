import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo } from 'react';

import {
  WATCHDOG_INSIGHTS_POLL_MS,
  WATCHDOG_INSIGHTS_WINDOW_PARAM,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { getWatchdogInsights } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogInsightsView, WatchdogUrlParams } from '@/types/watchdog-explorer.types';
import {
  buildWatchdogEventsLink,
  getWatchdogWindowStart,
  parseWatchdogInsightsWindow,
} from '@/utilities/watchdog-explorer-url.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Insights for the chosen window; picking a top source/kind/domain opens the events narrowed to it. */
export function useWatchdogInsights({ params, update }: WatchdogUrlParams): WatchdogInsightsView {
  const router = useRouter();
  const windowKey = useMemo(() => parseWatchdogInsightsWindow(params), [params]);
  const result = useQuery({
    queryKey: queryKeys.watchdogInsights.window(windowKey),
    queryFn: () => getWatchdogInsights(windowKey),
    refetchInterval: WATCHDOG_INSIGHTS_POLL_MS,
  });
  const setWindow = useCallback(
    (next: WatchdogInsightsWindow) => update((p) => p.set(WATCHDOG_INSIGHTS_WINDOW_PARAM, next)),
    [update],
  );
  const applyFilter = useCallback(
    (field: WatchdogFilterField, value: string) =>
      router.push(buildWatchdogEventsLink(field, value, getWatchdogWindowStart(windowKey))),
    [router, windowKey],
  );
  return {
    window: windowKey,
    setWindow,
    data: result.data ?? null,
    isLoading: result.isLoading,
    isError: result.isError,
    error: resolveWatchdogLoadError(result.error),
    retry: () => void result.refetch(),
    applyFilter,
  };
}
