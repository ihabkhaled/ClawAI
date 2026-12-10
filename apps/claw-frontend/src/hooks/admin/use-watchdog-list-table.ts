import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { WATCHDOG_POLL_MS } from '@/constants/admin-watchdog.constants';
import { useWatchdogExport } from '@/hooks/admin/use-watchdog-export';
import { useWatchdogTableControls } from '@/hooks/admin/use-watchdog-table-controls';
import { useWatchdogTableUrlState } from '@/hooks/admin/use-watchdog-table-url-state';
import type {
  WatchdogListTableOptions,
  WatchdogTableView,
  WatchdogUrlParams,
} from '@/types/watchdog-explorer.types';
import {
  buildWatchdogTableQuery,
  toWatchdogExportQuery,
} from '@/utilities/watchdog-explorer-query.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/**
 * One server-side list: URL state -> query (previous page kept while the next loads) -> table view,
 * with an export of the same filters.
 */
export function useWatchdogListTable<T>(
  url: WatchdogUrlParams,
  { kind, dataset, queryKeyOf, fetchPage, extraQuery, enabled = true }: WatchdogListTableOptions<T>,
): WatchdogTableView<T> {
  const urlState = useWatchdogTableUrlState(url, kind);
  const controls = useWatchdogTableControls(urlState, kind);
  const query = { ...buildWatchdogTableQuery(kind, urlState.state), ...extraQuery };
  const result = useQuery({
    queryKey: queryKeyOf(query),
    queryFn: () => fetchPage(query),
    placeholderData: keepPreviousData,
    refetchInterval: WATCHDOG_POLL_MS,
    enabled,
  });
  const exporter = useWatchdogExport({
    dataset,
    getFilters: () => toWatchdogExportQuery(query),
  });
  const data = result.data;
  return {
    kind,
    rows: data?.items ?? [],
    total: data?.total ?? 0,
    page: data?.page ?? urlState.state.page,
    pageSize: data?.pageSize ?? urlState.state.pageSize,
    totalPages: data?.totalPages ?? 1,
    facets: data?.facets ?? {},
    state: urlState.state,
    controls,
    isLoading: result.isLoading,
    isFetching: result.isFetching,
    isError: result.isError,
    error: resolveWatchdogLoadError(result.error),
    retry: () => void result.refetch(),
    exporter,
  };
}
