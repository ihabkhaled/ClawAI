import { useInfiniteQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import {
  HIGHLIGHT_POLL_MAX_ATTEMPTS,
  HIGHLIGHT_POLL_MS,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
} from '@/constants/highlight.constants';
import { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightHistoryResult } from '@/types/highlight.types';

/** The user's in-progress jobs by cursor. Polls (bounded) only while one of them can still change. */
export function useHighlightHistory(enabled = true): UseHighlightHistoryResult {
  const query = useInfiniteQuery({
    queryKey: queryKeys.highlights.jobs(),
    queryFn: ({ pageParam }) => highlightRepository.listJobs(pageParam, HighlightsPageTab.Active),
    initialPageParam: null as string | null,
    enabled,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: ({ state }) => {
      const isRunning = state.data?.pages.some((page) =>
        page.items.some((job) => !HIGHLIGHT_TERMINAL_JOB_STATUSES.has(job.status)),
      );
      return isRunning === true && state.dataUpdateCount < HIGHLIGHT_POLL_MAX_ATTEMPTS
        ? HIGHLIGHT_POLL_MS
        : false;
    },
  });
  const jobs = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const { fetchNextPage, refetch } = query;

  return {
    jobs,
    isLoading: query.isLoading,
    isError: query.isError,
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
    loadMore: useCallback((): void => void fetchNextPage(), [fetchNextPage]),
    retry: useCallback((): void => void refetch(), [refetch]),
  };
}
