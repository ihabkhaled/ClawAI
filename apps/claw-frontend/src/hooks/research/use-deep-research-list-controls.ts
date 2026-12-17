import { useCallback, useMemo } from 'react';

import { DEEP_RESEARCH_EMPTY_FILTERS } from '@/constants/deep-research-jobs.constants';
import { DeepResearchListSort } from '@/enums/deep-research-jobs.enum';
import { useWatchdogUrlParams } from '@/hooks/admin/use-watchdog-url-params';
import { useUrlSearchDraft } from '@/hooks/observability/use-url-search-draft';
import type {
  DeepResearchListControls,
  DeepResearchListFilters,
} from '@/types/deep-research-jobs.types';
import { deepListQueryFrom, hasDeepListFilters } from '@/utilities/deep-research-jobs.utility';

/**
 * Search, filters, sort, page and page size of the Deep research jobs table, kept in the URL
 * (`q`, `status`, `sort`, `order`, `limit`, `page`, ...) so a link or a reload shows the same list.
 * The search text is debounced: the URL, and so the request, changes when typing pauses.
 * Page sizes here are 10, 25, 50 and 100 (this table only).
 */
export function useDeepResearchListControls(): DeepResearchListControls {
  const { params, update } = useWatchdogUrlParams();
  const query = useMemo(() => deepListQueryFrom((name) => params.get(name) ?? ''), [params]);

  const writeSearch = useCallback(
    (next: string): void => {
      update((search) => {
        if (next === '') {
          search.delete('q');
        } else {
          search.set('q', next);
        }
        search.delete('page');
      });
    },
    [update],
  );
  const { draft, setDraft } = useUrlSearchDraft(query.q, writeSearch);

  const setFilter = useCallback(
    (name: keyof DeepResearchListFilters, value: string): void => {
      update((search) => {
        if (value === '') {
          search.delete(name);
        } else {
          search.set(name, value);
        }
        search.delete('page');
      });
    },
    [update],
  );

  return {
    searchDraft: draft,
    query,
    hasActiveFilters: hasDeepListFilters(query),
    setSearchDraft: setDraft,
    setFilter,
    clearFilters: () => {
      update((search) => {
        for (const name of Object.keys(DEEP_RESEARCH_EMPTY_FILTERS)) {
          search.delete(name);
        }
        search.delete('page');
      });
    },
    setSort: (column: DeepResearchListSort) => {
      update((search) => {
        search.set('sort', column);
        search.set('order', column === DeepResearchListSort.TITLE ? 'asc' : 'desc');
        search.delete('page');
      });
    },
    toggleOrder: () => {
      update((search) => {
        search.set('sort', query.sort === '' ? DeepResearchListSort.CREATED_AT : query.sort);
        search.set('order', query.order === 'desc' ? 'asc' : 'desc');
        search.delete('page');
      });
    },
    setLimit: (limit: number) => {
      update((search) => {
        search.set('limit', String(limit));
        search.delete('page');
      });
    },
    setPage: (page: number) => {
      update((search) => {
        if (page <= 1) {
          search.delete('page');
        } else {
          search.set('page', String(page));
        }
      });
    },
  };
}
