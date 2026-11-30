import { useQuery } from '@tanstack/react-query';

import { billingRepository } from '@/repositories/billing/billing.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseMyUsageByClientReturn } from '@/types/client-surface.types';

/** The signed-in user's own usage of the last 30 days, split by app. */
export function useMyUsageByClient(): UseMyUsageByClientReturn {
  const query = useQuery({
    queryKey: queryKeys.myUsage.byClient,
    queryFn: () => billingRepository.getMyUsageByClient(),
  });
  return {
    lines: query.data?.byClient ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => {
      void query.refetch();
    },
  };
}
