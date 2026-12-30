import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { DeepResearchJobStatus } from '@/enums/deep-research.enum';
import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepResearchPauseJob,
  UseDeepResearchPauseReturn,
} from '@/types/deep-research-pause.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';
import {
  canFinishDeepJob,
  deepBudgetQuestionOf,
  deepTopUpAmountOf,
} from '@/utilities/deep-research-pause.utility';

/**
 * The owner's two answers to a job: add money so it goes on, or finish now. The server decides every amount and
 * takes one approval per pause, so a second press changes nothing. After either answer the job is read again.
 */
export function useDeepResearchPause(job: DeepResearchPauseJob): UseDeepResearchPauseReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [finishOpen, setFinishOpen] = useState(false);
  const question = deepBudgetQuestionOf(job);
  const addMicroUsd = deepTopUpAmountOf(amount, question?.topUp ?? null);
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(job.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.eligibility() });
  };
  const failed = (error: unknown): void => {
    showToast.error({
      title: t('common.error'),
      description: resolveApiErrorMessage(error, t, t('deepResearchJobs.pause.failed')),
    });
    // The question may have been answered elsewhere; show what the server says now.
    refresh();
  };
  const top = useMutation({
    mutationFn: (add: number) => {
      if (question === null) {
        return Promise.reject(new Error('no question to answer'));
      }
      return deepResearchRepository.topUp(job.id, {
        pauseId: question.pauseId,
        revision: question.revision,
        addMicroUsd: add,
        expectedTotalMicroUsd: question.limitMicroUsd + add,
      });
    },
    onSuccess: () => {
      setAmount('');
      refresh();
    },
    onError: failed,
  });
  const end = useMutation({
    mutationFn: () =>
      deepResearchRepository.finish(
        job.id,
        question === null ? {} : { pauseId: question.pauseId, revision: question.revision },
      ),
    onSuccess: () => {
      setFinishOpen(false);
      refresh();
    },
    onError: (error: unknown) => {
      setFinishOpen(false);
      failed(error);
    },
  });
  return {
    question,
    isExtending: job.status === DeepResearchJobStatus.EXTENDING,
    canFinish: canFinishDeepJob(job),
    amount,
    setAmount,
    addMicroUsd,
    addBudget: () => {
      if (addMicroUsd !== null && !top.isPending) {
        top.mutate(addMicroUsd);
      }
    },
    isAdding: top.isPending,
    finishOpen,
    setFinishOpen,
    finish: () => end.mutate(),
    isFinishing: end.isPending,
  };
}
