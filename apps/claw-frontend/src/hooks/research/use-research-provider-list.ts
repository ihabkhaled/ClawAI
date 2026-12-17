import { useMemo, useState } from 'react';

import { usePagination } from '@/hooks/use-pagination';
import type { ResearchProviderListView } from '@/types/research-provider-edit.types';
import type { SanitizedResearchProvider } from '@/types/research.types';
import { clampPage } from '@/utilities/pagination.utility';
import { filterResearchProviders } from '@/utilities/research-provider-edit.utility';

/** Search and paging over the provider list with the app's shared pager. */
export function useResearchProviderList(
  providers: readonly SanitizedResearchProvider[],
): ResearchProviderListView {
  const [query, setQueryState] = useState('');
  const paging = usePagination();
  const filtered = useMemo(() => filterResearchProviders(providers, query), [providers, query]);
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / paging.pageSize));
  const page = clampPage(paging.page, totalPages);
  const rows = useMemo(
    () => filtered.slice((page - 1) * paging.pageSize, page * paging.pageSize),
    [filtered, page, paging.pageSize],
  );
  return {
    query,
    setQuery: (next) => {
      setQueryState(next);
      paging.reset();
    },
    rows,
    total,
    page,
    pageSize: paging.pageSize,
    totalPages,
    goToPage: paging.goToPage,
    setPageSize: paging.setPageSize,
  };
}
