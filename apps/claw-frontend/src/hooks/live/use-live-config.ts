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
