import { useQuery } from '@tanstack/react-query';

import { QUERY_POLL_BACKGROUND_MS } from '@/constants/query-policy.constants';
import { useObservabilityScope } from '@/hooks/observability/use-observability-scope';
import { observabilityExplorerRepository } from '@/repositories/admin/observability-explorer.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseObservabilityClientsReturn } from '@/types/client-surface.types';

/** Usage by app under the shared period and filters (a provider page adds its provider). */
export function useObservabilityClients(provider: string | null): UseObservabilityClientsReturn {
  const { scope, issue } = useObservabilityScope();

  const query = useQuery({
    queryKey: queryKeys.observabilityExplorer.clients(
      { ...scope.selection, ...scope.filters },
      provider,
    ),
    enabled: issue === null,
    refetchInterval: QUERY_POLL_BACKGROUND_MS,
    placeholderData: (previous) => previous,
    queryFn: () =>
      observabilityExplorerRepository.getClients({
        ...scope.buildParams(),
        ...(provider === null ? {} : { provider }),
      }),
  });

  return {
    lines: query.data?.clients ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: () => {
      void query.refetch();
    },
  };
}
