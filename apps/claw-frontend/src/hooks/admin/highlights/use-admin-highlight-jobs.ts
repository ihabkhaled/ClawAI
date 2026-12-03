import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  HIGHLIGHT_ADMIN_JOB_DEFAULT_PAGE_SIZE,
  HIGHLIGHT_ADMIN_JOB_PAGE_SIZES,
} from '@/constants/highlight-admin.constants';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseAdminHighlightJobsResult } from '@/types/highlight-admin.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * Every user's jobs (no titles or links) and the emergency stop, one page at a time. The server pages
 * by cursor (no offset scan, no total count), so Previous steps back through the cursors already seen.
 * Nothing is read until `enabled` (the Jobs tab is open).
 */
export function useAdminHighlightJobs(
  t: TranslateFunction,
  enabled: boolean,
): UseAdminHighlightJobsResult {
  const client = useQueryClient();
  const [stopId, setStopId] = useState<string | null>(null);
  const [pageSize, setPageSizeState] = useState(HIGHLIGHT_ADMIN_JOB_DEFAULT_PAGE_SIZE);
  // cursors[n] opens page n + 1; the first page has no cursor.
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const page = cursors.length;
  const cursor = cursors[page - 1] ?? null;
  const query = useQuery({
    queryKey: queryKeys.highlights.adminJobs(pageSize, cursor),
    queryFn: () => highlightAdminRepository.listJobs(cursor, pageSize),
    enabled,
    placeholderData: keepPreviousData,
  });
  const nextCursor = query.data?.nextCursor ?? null;
  const stop = useMutation({
    mutationFn: (jobId: string) => highlightAdminRepository.stopJob(jobId),
    onSuccess: () => {
      showToast.success({
        title: t('common.success'),
        description: t('highlights.admin.stopped'),
      });
      void client.invalidateQueries({ queryKey: queryKeys.highlights.all });
    },
    onError: (error: Error) =>
      showToast.error({
        title: t('common.error'),
        description: highlightRequestErrorMessage(error, t, 'highlights.errors.unknown'),
      }),
    onSettled: () => setStopId(null),
  });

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
    setPageSize: (size) => {
      if (!HIGHLIGHT_ADMIN_JOB_PAGE_SIZES.includes(size)) {
        return;
      }
      setPageSizeState(size);
      setCursors([null]);
    },
    retry: () => void query.refetch(),
    stopId,
    isStopping: stop.isPending,
    askStop: setStopId,
    dismissStop: () => setStopId(null),
    confirmStop: () => (stopId === null ? undefined : stop.mutate(stopId)),
  };
}
