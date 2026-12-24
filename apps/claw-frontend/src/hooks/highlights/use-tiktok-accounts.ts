import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseTiktokAccountsResult } from '@/types/highlight-tiktok.types';

/** The linked TikTok accounts and whether posting is set up at all. */
export function useTiktokAccounts(enabled = true): UseTiktokAccountsResult {
  const query = useQuery({
    queryKey: queryKeys.highlights.tiktokAccounts(),
    queryFn: () => highlightTiktokRepository.listAccounts(),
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
