import { useQuery } from '@tanstack/react-query';

import { DEEP_RESEARCH_POLL_MS } from '@/constants/deep-research.constants';
import { useDeepResearchListControls } from '@/hooks/research/use-deep-research-list-controls';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchJobsListReturn } from '@/types/deep-research-jobs.types';
import { deepListRequestParams, shouldPollDeepJobs } from '@/utilities/deep-research-jobs.utility';

/**
 * The signed-in user's jobs, one page. The page is asked again only while a job shown on it is
 * still working and was started within the day every job ends in; the previous page stays on
 * screen while the next loads.
 */
export function useDeepResearchJobsList(): UseDeepResearchJobsListReturn {
  const controls = useDeepResearchListControls();
  const { query } = controls;
  const list = useQuery({
    queryKey: queryKeys.deepResearch.jobsPage(query),
    queryFn: () => deepResearchRepository.listPage(deepListRequestParams(query)),
    placeholderData: (previous) => previous,
    refetchInterval: (state) =>
      shouldPollDeepJobs(state.state.data?.data ?? [], Date.now()) ? DEEP_RESEARCH_POLL_MS : false,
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
