import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { usePagination } from '@/hooks/use-pagination';
import { useTranslation } from '@/lib/i18n';
import { refundsRepository } from '@/repositories/admin/refunds.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminTopupRefundsResult } from '@/types';

export function useAdminTopupRefunds(): UseAdminTopupRefundsResult {
  const { t, locale } = useTranslation();
  const { page, pageSize, goToPage, setPageSize } = usePagination();
  const query = useQuery({
    queryKey: queryKeys.adminRefunds.topupTransactions(page, pageSize),
    queryFn: () => refundsRepository.listTopupTransactions(page, pageSize),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
  const retry = useCallback((): void => {
    void query.refetch();
  }, [query]);

  return {
    transactions: query.data?.data ?? [],
    total: query.data?.meta.total ?? 0,
    totalPages: query.data?.meta.totalPages ?? 0,
    page,
    pageSize,
    setPage: goToPage,
    setPageSize,
    isLoading: query.isLoading,
    isError: query.isError,
    error: (query.error as Error | null) ?? null,
    retry,
    locale,
    t,
  };
}
