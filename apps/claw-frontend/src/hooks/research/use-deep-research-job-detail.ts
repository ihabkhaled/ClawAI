import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';

import { DEEP_RESEARCH_NOT_FOUND_STATUS } from '@/constants/deep-research-jobs.constants';
import { DEEP_RESEARCH_POLL_MS } from '@/constants/deep-research.constants';
import { useDeepResearchActions } from '@/hooks/research/use-deep-research-actions';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import type { UseDeepResearchJobDetailReturn } from '@/types/deep-research-jobs.types';
import { deepJobPollDelayMs } from '@/utilities/deep-research-status.utility';
import { isAwaitingDeepReport } from '@/utilities/deep-research.utility';

/** One job for `/deep-research/[jobId]`. Asked again only while it is working or its report is arriving. */
export function useDeepResearchJobDetail(): UseDeepResearchJobDetailReturn {
  const params = useParams<{ jobId: string }>();
  const jobId = typeof params.jobId === 'string' ? params.jobId : '';
  const actions = useDeepResearchActions();
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const detail = useQuery({
    queryKey: queryKeys.deepResearch.job(jobId),
    queryFn: () => deepResearchRepository.get(jobId),
    enabled: jobId !== '',
    retry: (count, error) =>
      !(error instanceof ApiClientError && error.status === DEEP_RESEARCH_NOT_FOUND_STATUS) &&
      count < 2,
    refetchInterval: (state) => {
      const job = state.state.data;
      const now = Date.now();
      if (job === undefined) {
        return false;
      }
      return isAwaitingDeepReport(job, now) ? DEEP_RESEARCH_POLL_MS : deepJobPollDelayMs(job, now);
    },
  });
  const notFound =
    detail.error instanceof ApiClientError &&
    detail.error.status === DEEP_RESEARCH_NOT_FOUND_STATUS;
  return {
    job: detail.data ?? null,
    isLoading: detail.isLoading,
    isNotFound: notFound,
    isError: detail.isError && !notFound,
    isAttaching: actions.isAttaching,
    isCancelOpen,
    actionErrorKey: actions.errorKey,
    useInChat: (job) => actions.useInChat(job),
    askCancel: () => setIsCancelOpen(true),
    dismissCancel: () => setIsCancelOpen(false),
  };
}
