import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { DEEP_RESEARCH_POLL_MS } from '@/constants/deep-research.constants';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchQueriesReturn } from '@/types/deep-research.types';
import { isActiveDeepJob, isAwaitingDeepReport } from '@/utilities/deep-research.utility';

/**
 * The user's eligibility, jobs and the selected job. Polling runs only while a
 * job is still active, and every job ends within 24 hours.
 */
export function useDeepResearchQueries(): DeepResearchQueriesReturn {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const eligibility = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    // A job ends in the background, so "you already have one running" must be asked again.
    refetchInterval: (query) =>
      query.state.data?.reason === DeepResearchRefusal.ALREADY_RUNNING
        ? DEEP_RESEARCH_POLL_MS
        : false,
  });
  const jobs = useQuery({
    queryKey: queryKeys.deepResearch.jobs(),
    queryFn: () => deepResearchRepository.list(),
    refetchInterval: (query) =>
      (query.state.data ?? []).some(isActiveDeepJob) ? DEEP_RESEARCH_POLL_MS : false,
  });
  const shownId = selectedId ?? jobs.data?.at(0)?.id ?? null;
  const detail = useQuery({
    queryKey: queryKeys.deepResearch.job(shownId ?? ''),
    queryFn: () => deepResearchRepository.get(shownId ?? ''),
    enabled: shownId !== null,
    refetchInterval: (query) => {
      const job = query.state.data;
      return job !== undefined && (isActiveDeepJob(job) || isAwaitingDeepReport(job, Date.now()))
        ? DEEP_RESEARCH_POLL_MS
        : false;
    },
  });
  return { eligibility, jobs, detail, select: setSelectedId };
}
