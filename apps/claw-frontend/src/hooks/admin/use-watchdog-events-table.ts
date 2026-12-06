import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { WATCHDOG_POLL_MS } from '@/constants/admin-watchdog.constants';
import { WATCHDOG_TABLE_FILTER_FIELDS } from '@/constants/watchdog-explorer.constants';
import { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogTableControls } from '@/hooks/admin/use-watchdog-table-controls';
import { useWatchdogTableUrlState } from '@/hooks/admin/use-watchdog-table-url-state';
import { listWatchdogEvents } from '@/repositories/admin/security-watchdog.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogEventsView, WatchdogUrlParams } from '@/types/watchdog-explorer.types';
import { buildWatchdogListQuery } from '@/utilities/watchdog-explorer-query.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** The events explorer: URL state -> query (previous page kept while the next loads) -> table view. */
export function useWatchdogEventsTable(url: WatchdogUrlParams): WatchdogEventsView {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const kind = WatchdogTableKind.EVENTS;
  const urlState = useWatchdogTableUrlState(url, kind);
  const controls = useWatchdogTableControls(urlState, kind);
  const query = buildWatchdogListQuery(urlState.state, WATCHDOG_TABLE_FILTER_FIELDS[kind]);
  const result = useQuery({
    queryKey: queryKeys.watchdogEvents.list(query),
    queryFn: () => listWatchdogEvents(query),
    placeholderData: keepPreviousData,
    refetchInterval: WATCHDOG_POLL_MS,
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
    expandedId,
    toggleExpanded: (id) => setExpandedId((current) => (current === id ? null : id)),
  };
}
