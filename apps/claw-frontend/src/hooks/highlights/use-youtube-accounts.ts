import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseYoutubeAccountsResult } from '@/types/highlight.types';

/** The linked channels and whether uploading is set up at all. */
export function useYoutubeAccounts(enabled = true): UseYoutubeAccountsResult {
  const query = useQuery({
    queryKey: queryKeys.highlights.youtubeAccounts(),
    queryFn: () => highlightYoutubeRepository.listAccounts(),
    enabled,
  });
  const { refetch } = query;
  return {
    availability: query.data?.availability ?? null,
    accounts: query.data?.items ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    retry: useCallback((): void => void refetch(), [refetch]),
  };
}
