import { useQuery } from '@tanstack/react-query';

import { RESEARCH_HEALTH_REFETCH_MS } from '@/constants/research-governance.constants';
import { researchGovernanceRepository } from '@/repositories/research/research-governance.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseResearchProviderHealthReturn } from '@/types/research-governance.types';

/** Search provider outcomes since research-service started; re-read once a minute while open. */
export function useResearchProviderHealth(): UseResearchProviderHealthReturn {
  const query = useQuery({
    queryKey: queryKeys.researchGovernance.health(),
    queryFn: () => researchGovernanceRepository.providerHealth(),
    refetchInterval: (current) =>
      current.state.status === 'error' ? false : RESEARCH_HEALTH_REFETCH_MS,
  });
  return {
    report: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    refresh: () => void query.refetch(),
  };
}
