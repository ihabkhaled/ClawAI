import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { deepResearchOwnerPauseRepository } from '@/repositories/research/deep-research-owner-pause.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchOwnerPauseJob,
  DeepResearchOwnerPauseRef,
  UseDeepResearchOwnerPauseReturn,
} from '@/types/deep-research-owner-pause.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';
import { deepOwnerPauseRefOf } from '@/utilities/deep-research-owner-pause.utility';

/** Pause, resume and finish for the job's owner. The server decides; after any answer the job is read again. */
export function useDeepResearchOwnerPause(
  job: DeepResearchOwnerPauseJob,
): UseDeepResearchOwnerPauseReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [finishOpen, setFinishOpen] = useState(false);
  const ref = deepOwnerPauseRefOf(job);
  const settled = (): void => {
    setFinishOpen(false);
    void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(job.id) });
  };
  const failed = (error: unknown): void => {
    showToast.error({
      title: t('common.error'),
      description: resolveApiErrorMessage(error, t, t('deepResearchJobs.ownerPause.failed')),
    });
  };
  const answered = { onError: failed, onSettled: settled };
  const answer = (send: (from: DeepResearchOwnerPauseRef) => Promise<void>): Promise<void> =>
    ref === null ? Promise.reject(new Error('no pause to answer')) : send(ref);
  const pause = useMutation({
    mutationFn: () => deepResearchOwnerPauseRepository.pause(job.id),
    ...answered,
  });
  const resume = useMutation({
    mutationFn: () => answer((from) => deepResearchOwnerPauseRepository.resume(job.id, from)),
    ...answered,
  });
  const finish = useMutation({
    mutationFn: () => answer((from) => deepResearchOwnerPauseRepository.finish(job.id, from)),
    ...answered,
  });
  return {
    ref,
    pause: () => pause.mutate(),
    isPausing: pause.isPending,
    resume: () => resume.mutate(),
    isResuming: resume.isPending,
    finishOpen,
    setFinishOpen,
    finish: () => finish.mutate(),
    isFinishing: finish.isPending,
  };
}
