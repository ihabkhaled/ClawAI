import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { DEEP_RESEARCH_THREAD_TITLE_MAX } from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchJob, UseDeepResearchActionsReturn } from '@/types/deep-research.types';

/** Cancel a job, or open a new chat whose research memory holds the job's sources. */
export function useDeepResearchActions(): UseDeepResearchActionsReturn {
  const client = useQueryClient();
  const router = useRouter();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const cancel = useMutation({
    mutationFn: (jobId: string) => deepResearchRepository.cancel(jobId),
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.deepResearch.all }),
    onError: () => setErrorKey('deepResearch.errors.cancel'),
  });
  const attach = useMutation({
    mutationFn: async (job: DeepResearchJob) => {
      const title = job.topic.slice(0, DEEP_RESEARCH_THREAD_TITLE_MAX);
      const thread = await chatRepository.createThread({ title });
      await deepResearchRepository.attachToChat(job.id, thread.id);
      await deepResearchRepository.useInThread(job.id, thread.id);
      return thread.id;
    },
    onSuccess: (threadId) => router.push(`${ROUTES.CHAT}/${threadId}`),
    onError: () => setErrorKey('deepResearch.errors.attach'),
  });
  return {
    errorKey,
    cancellingId: cancel.isPending ? (cancel.variables ?? null) : null,
    isAttaching: attach.isPending,
    cancel: (jobId) => {
      setErrorKey(null);
      cancel.mutate(jobId);
    },
    useInChat: (job) => {
      setErrorKey(null);
      attach.mutate(job);
    },
  };
}
