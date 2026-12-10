import { useCallback } from 'react';

import { WatchdogSortOrder } from '@/enums/watchdog-sort-order.enum';
import type { WatchdogTableKind } from '@/enums/watchdog-table-kind.enum';
import { useWatchdogSearchInput } from '@/hooks/admin/use-watchdog-search-input';
import type { WatchdogTableControls, WatchdogUrlState } from '@/types/watchdog-explorer.types';
import {
  hasWatchdogActiveFilters,
  toggleWatchdogFilterValue,
} from '@/utilities/watchdog-explorer-query.utility';
import { createWatchdogTableState } from '@/utilities/watchdog-explorer-url.utility';

/** Every control of a table, each one a patch of the URL state; any filter change returns to page 1. */
export function useWatchdogTableControls(
  { state, patch }: WatchdogUrlState,
  kind: WatchdogTableKind,
): WatchdogTableControls {
  const search = useWatchdogSearchInput(state.q, (q) => patch({ q, page: 1 }));
  const clear = useCallback(() => {
    search.setText('');
    patch({ ...createWatchdogTableState(kind), pageSize: state.pageSize });
  }, [patch, kind, state.pageSize, search]);

  return {
    searchText: search.text,
    onSearchText: search.setText,
    toggleFilter: (field, value) =>
      patch({
        filters: {
          ...state.filters,
          [field]: toggleWatchdogFilterValue(field, state.filters[field], value),
        },
        page: 1,
      }),
    setRange: (range) => patch({ ...range, page: 1 }),
    setAcknowledged: (acknowledged) => patch({ acknowledged, page: 1 }),
    setSort: (sort) =>
      patch({
        sort,
        order:
          sort === state.sort && state.order === WatchdogSortOrder.DESC
            ? WatchdogSortOrder.ASC
            : WatchdogSortOrder.DESC,
        page: 1,
      }),
    setPage: (page) => patch({ page }),
    setPageSize: (pageSize) => patch({ pageSize, page: 1 }),
    clear,
    hasActiveFilters: hasWatchdogActiveFilters(state),
  };
}
