import { useQuery } from '@tanstack/react-query';

import {
  QUERY_POLL_ERROR_MAX_ATTEMPTS,
  QUERY_POLL_LIVE_MS,
} from '@/constants/query-policy.constants';
import { researchRepository } from '@/repositories/research/research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { ResearchRun } from '@/types';
import { hasActiveResearchRun } from '@/utilities/research-run.utility';

export function useResearchRuns(limit = 20): {
  runs: ResearchRun[];
  isLoading: boolean;
  isError: boolean;
} {
  const query = useQuery({
    queryKey: queryKeys.researchRuns.list(limit),
    // Run status advances RUNNING to COMPLETED on its own, so poll only while the list holds a run that can
    // still change. Otherwise stop: returning to the tab (window focus) or opening the page again refetches.
    // A failed load is retried at the same beat, at most QUERY_POLL_ERROR_MAX_ATTEMPTS times in all.
    refetchInterval: (current) => {
      const { data, status, errorUpdateCount } = current.state;
      if (status === 'error') {
        return errorUpdateCount < QUERY_POLL_ERROR_MAX_ATTEMPTS ? QUERY_POLL_LIVE_MS : false;
      }
      return hasActiveResearchRun(data ?? [], Date.now()) ? QUERY_POLL_LIVE_MS : false;
    },
    queryFn: () => researchRepository.listRuns(limit),
    staleTime: 10_000,
  });
  return {
    runs: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
  };
}

export function useResearchRun(id: string): {
  run: ResearchRun | undefined;
  isLoading: boolean;
  isError: boolean;
} {
  const query = useQuery({
    queryKey: queryKeys.researchRuns.detail(id),
    // Same, for the run being watched.
    refetchInterval: QUERY_POLL_LIVE_MS,
    queryFn: () => researchRepository.getRun(id),
    enabled: id.length > 0,
  });
  return {
    run: query.data,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
