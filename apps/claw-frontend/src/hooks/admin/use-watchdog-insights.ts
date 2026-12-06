import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import {
  WATCHDOG_INSIGHTS_POLL_MS,
  WATCHDOG_INSIGHTS_WINDOW_PARAM,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { getWatchdogInsights } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogInsightsView, WatchdogUrlParams } from '@/types/watchdog-explorer.types';
import {
  parseWatchdogInsightsWindow,
  parseWatchdogTableState,
  writeWatchdogTableState,
} from '@/utilities/watchdog-explorer-url.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Insights for the chosen window; picking a top source/kind/domain narrows the events table to it. */
export function useWatchdogInsights({ params, update }: WatchdogUrlParams): WatchdogInsightsView {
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
      update((p) => {
        const current = parseWatchdogTableState(p, WatchdogTableKind.EVENTS);
        writeWatchdogTableState(p, WatchdogTableKind.EVENTS, {
          ...current,
          filters: { ...current.filters, [field]: [value] },
          page: 1,
        });
      }),
    [update],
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
