import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import {
  HIGHLIGHT_PREVIOUS_JOB_DEFAULT_PAGE_SIZE,
  HIGHLIGHT_PREVIOUS_JOB_PAGE_SIZES,
  HIGHLIGHT_PREVIOUS_JOB_SEARCH_DEBOUNCE_MS,
} from '@/constants/highlight.constants';
import { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import { useDebounce } from '@/hooks/common/use-debounce';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightPreviousJobsResult } from '@/types/highlight.types';

/**
 * The user's finished, failed and cancelled jobs, one page at a time, matched against a search
 * term server-side. The server pages by cursor, so Previous steps back through cursors already seen.
 */
export function useHighlightPreviousJobs(): UseHighlightPreviousJobsResult {
  const [pageSize, setPageSizeState] = useState(HIGHLIGHT_PREVIOUS_JOB_DEFAULT_PAGE_SIZE);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, HIGHLIGHT_PREVIOUS_JOB_SEARCH_DEBOUNCE_MS);
  // cursors[n] opens page n + 1; the first page has no cursor.
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const page = cursors.length;
  const cursor = cursors[page - 1] ?? null;

  // A new (debounced) search term always starts over from page 1.
  useEffect(() => {
    setCursors([null]);
  }, [debouncedSearch]);

  const query = useQuery({
    queryKey: queryKeys.highlights.previousJobs(pageSize, cursor, debouncedSearch),
    queryFn: () =>
      highlightRepository.listJobs(
        cursor,
        HighlightsPageTab.Previous,
        debouncedSearch === '' ? undefined : debouncedSearch,
        pageSize,
      ),
    placeholderData: keepPreviousData,
  });
  const nextCursor = query.data?.nextCursor ?? null;

  return {
    jobs: query.data?.items ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    isFetching: query.isFetching,
    page,
    pageSize,
    hasPrevious: page > 1,
    hasNext: nextCursor !== null && !query.isPlaceholderData,
    goPrevious: () => setCursors((seen) => (seen.length > 1 ? seen.slice(0, -1) : seen)),
    goNext: () =>
      setCursors((seen) =>
        nextCursor === null || seen.at(-1) === nextCursor ? seen : [...seen, nextCursor],
      ),
    setPageSize: (size: number) => {
      if (!HIGHLIGHT_PREVIOUS_JOB_PAGE_SIZES.includes(size)) {
        return;
      }
      setPageSizeState(size);
      setCursors([null]);
    },
    search,
    setSearch,
    retry: () => void query.refetch(),
  };
}
