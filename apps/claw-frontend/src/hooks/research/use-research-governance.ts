import { useQuery, useQueryClient } from '@tanstack/react-query';

import { RESEARCH_GOVERNANCE_STALE_MS } from '@/constants/research-governance.constants';
import { researchGovernanceRepository } from '@/repositories/research/research-governance.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseResearchGovernanceReturn } from '@/types/research-governance.types';

/** The research depth settings and plan rows. Writers invalidate `queryKeys.researchGovernance.all`. */
export function useResearchGovernance(): UseResearchGovernanceReturn {
  const query = useQuery({
    queryKey: queryKeys.researchGovernance.settings(),
    queryFn: () => researchGovernanceRepository.get(),
    staleTime: RESEARCH_GOVERNANCE_STALE_MS,
  });
  return { view: query.data ?? null, isLoading: query.isLoading, isError: query.isError };
}

/** Reloads the settings and the cost estimates after a write. */
export function useRefreshResearchGovernance(): () => Promise<void> {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: queryKeys.researchGovernance.all });
}
