import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseAdminHighlightJobsResult } from '@/types/highlight-admin.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { showToast } from '@/utilities/toast.utility';

/** Every user's jobs (no titles or links) and the emergency stop. */
export function useAdminHighlightJobs(t: TranslateFunction): UseAdminHighlightJobsResult {
  const client = useQueryClient();
  const [stopId, setStopId] = useState<string | null>(null);
  const query = useInfiniteQuery({
    queryKey: queryKeys.highlights.adminJobs(),
    queryFn: ({ pageParam }) => highlightAdminRepository.listJobs(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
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
    jobs: query.data?.pages.flatMap((page) => page.items) ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    hasMore: query.hasNextPage,
    loadMore: () => void query.fetchNextPage(),
    retry: () => void query.refetch(),
    stopId,
    isStopping: stop.isPending,
    askStop: setStopId,
    dismissStop: () => setStopId(null),
    confirmStop: () => (stopId === null ? undefined : stop.mutate(stopId)),
  };
}
