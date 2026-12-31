import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { QUERY_STALE_SESSION_MS } from '@/constants/query-policy.constants';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightConfigResult } from '@/types/highlight.types';

/**
 * `GET /highlights/config`: limits and gates. It answers while the feature is off. A failure is not
 * retried: where the service is not deployed the navigation simply stays hidden.
 */
export function useHighlightConfig(enabled = true): UseHighlightConfigResult {
  const query = useQuery({
    queryKey: queryKeys.highlights.config(),
    queryFn: () => highlightRepository.getConfig(),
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
