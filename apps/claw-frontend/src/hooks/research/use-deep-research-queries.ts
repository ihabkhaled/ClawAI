import { useQuery } from '@tanstack/react-query';

import { DEEP_RESEARCH_POLL_MS } from '@/constants/deep-research.constants';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchQueriesReturn } from '@/types/deep-research.types';

/** The user's eligibility. The jobs table and one job's page have their own hooks. */
export function useDeepResearchQueries(): DeepResearchQueriesReturn {
  const eligibility = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    // A job ends in the background, so "you already have one running" must be asked again.
    refetchInterval: (query) =>
      query.state.data?.reason === DeepResearchRefusal.ALREADY_RUNNING
        ? DEEP_RESEARCH_POLL_MS
        : false,
  });
  return { eligibility };
}
