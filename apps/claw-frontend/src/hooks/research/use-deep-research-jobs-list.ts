import { useQuery } from '@tanstack/react-query';

import { useDeepResearchListControls } from '@/hooks/research/use-deep-research-list-controls';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchJobsListReturn } from '@/types/deep-research-jobs.types';
import { deepJobsPollDelayMs, deepListRequestParams } from '@/utilities/deep-research-jobs.utility';

/**
 * The signed-in user's jobs, one page. The page is asked again only while a job shown on it is
 * not over and still within its polling bound (`deepJobPollDelayMs`); the previous page stays on
 * screen while the next loads.
 */
export function useDeepResearchJobsList(): UseDeepResearchJobsListReturn {
  const controls = useDeepResearchListControls();
  const { query } = controls;
  const list = useQuery({
    queryKey: queryKeys.deepResearch.jobsPage(query),
    queryFn: () => deepResearchRepository.listPage(deepListRequestParams(query)),
    placeholderData: (previous) => previous,
    refetchInterval: (state) => deepJobsPollDelayMs(state.state.data?.data ?? [], Date.now()),
  });
  return {
    controls,
    result: list.data ?? null,
    isLoading: list.isLoading,
    isError: list.isError,
    isFetching: list.isFetching,
    refetch: () => {
      void list.refetch();
    },
  };
}
