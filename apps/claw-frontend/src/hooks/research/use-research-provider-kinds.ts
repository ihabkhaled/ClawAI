import { useQuery } from '@tanstack/react-query';

import { QUERY_STALE_CONFIG_MS } from '@/constants/query-policy.constants';
import { researchProviderKindsRepository } from '@/repositories/research/research-provider-kinds.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  ResearchProviderKindDetail,
  ResearchProviderKindSummary,
} from '@/types/research-provider-kind.types';

/** The served kinds (label, brand), for any signed-in researcher. Empty until it loads or when it fails. */
export function useResearchProviderKinds(): {
  kinds: ResearchProviderKindSummary[];
  isLoading: boolean;
} {
  const query = useQuery({
    queryKey: queryKeys.researchProviderKinds.list(),
    queryFn: () => researchProviderKindsRepository.list(),
    staleTime: QUERY_STALE_CONFIG_MS,
  });
  return { kinds: query.data ?? [], isLoading: query.isLoading };
}

/** The admin view of the kinds; only asked for when `enabled` (an admin on a write screen). */
export function useResearchProviderKindDetails(enabled: boolean): {
  kinds: ResearchProviderKindDetail[];
  isLoading: boolean;
} {
  const query = useQuery({
    queryKey: queryKeys.researchProviderKinds.details(),
    queryFn: () => researchProviderKindsRepository.details(),
    staleTime: QUERY_STALE_CONFIG_MS,
    enabled,
  });
  return { kinds: query.data ?? [], isLoading: enabled && query.isLoading };
}
