import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { QUERY_STALE_SESSION_MS } from '@/constants/query-policy.constants';
import { liveRepository } from '@/repositories/live/live.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseLiveConfigResult } from '@/types/live.types';

/** `GET /live/config`: the platform switch and the account's Live limits. Not retried. */
export function useLiveConfig(enabled = true): UseLiveConfigResult {
  const query = useQuery({
    queryKey: queryKeys.live.config(),
    queryFn: () => liveRepository.getConfig(),
    staleTime: QUERY_STALE_SESSION_MS,
    retry: false,
    // A later observer must not refetch a failed read: that puts the page back to loading, which
    // unmounts the observer, which mounts it again, without end. `retry` below still asks again.
    retryOnMount: false,
    enabled,
  });
  const { refetch } = query;
  const retry = useCallback((): void => void refetch(), [refetch]);
  return {
    config: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    retry,
  };
}
