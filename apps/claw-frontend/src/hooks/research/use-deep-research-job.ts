import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { usePageVisible } from '@/hooks/common/use-page-visible';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchJobReturn } from '@/types/deep-research-chat.types';
import {
  deepCardPollDelay,
  isDeepJobRunning,
  toDeepResearchChatJob,
} from '@/utilities/deep-research-chat.utility';

/**
 * One job as a chat card shows it. It asks again only while the tab is visible, the job is running
 * and it is younger than the age bound. The id comes from the stored message, so a reload or another
 * device reads the same job. When the job ends the thread and the allowance are read again.
 */
export function useDeepResearchJob(jobId: string, threadId: string): UseDeepResearchJobReturn {
  const visible = usePageVisible();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.deepResearch.job(jobId),
    queryFn: () => deepResearchRepository.getChatJob(jobId),
    select: toDeepResearchChatJob,
    refetchInterval: (state) => deepCardPollDelay(state.state.data ?? null, visible, Date.now()),
    retry: false,
  });
  const job = query.data ?? null;
  const isRunning = isDeepJobRunning(job);
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !isRunning) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.threads.messagesAnyPage(threadId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.eligibility() });
    }
    wasRunning.current = isRunning;
  }, [isRunning, queryClient, threadId]);
  return { job, isLoading: query.isLoading, isError: query.isError, isRunning };
}
