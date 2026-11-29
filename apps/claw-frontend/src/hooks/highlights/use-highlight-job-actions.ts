import type { HighlightConfigResponse, HighlightJobDetail } from '@claw/shared-types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseHighlightJobActionsResult } from '@/types/highlight.types';
import { parseMajorToMicroUsd } from '@/utilities/credit.utility';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { suggestHighlightResumeCap } from '@/utilities/highlight-job.utility';
import { microUsdToDecimalString } from '@/utilities/model-cost.utility';
import { showToast } from '@/utilities/toast.utility';

/** Cancel (confirmed) and resume of a paused job with an approved maximum. */
export function useHighlightJobActions(
  jobId: string,
  job: HighlightJobDetail | null,
  config: HighlightConfigResponse | null,
  t: TranslateFunction,
): UseHighlightJobActionsResult {
  const client = useQueryClient();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const reload = (): void =>
    void client.invalidateQueries({ queryKey: queryKeys.highlights.job(jobId) });
  const fail = (fallback: string) => (error: Error) =>
    showToast.error({
      title: t('common.error'),
      description: highlightRequestErrorMessage(error, t, fallback),
    });
  const cancel = useMutation({
    mutationFn: () => highlightRepository.cancelJob(jobId),
    onSuccess: reload,
    onError: fail('highlights.job.cancelError'),
    onSettled: () => setConfirmingCancel(false),
  });
  const resume = useMutation({
    mutationFn: (approvedMaxMicroUsd: number) =>
      highlightRepository.resumeJob(jobId, {
        approvedMaxMicroUsd,
        policyVersion: config?.policyVersion ?? 0,
      }),
    onSuccess: reload,
    onError: fail('highlights.job.resumeError'),
  });
  const resumeText =
    typed ??
    (job === null || config === null
      ? ''
      : microUsdToDecimalString(suggestHighlightResumeCap(job, config)));
  const cap = parseMajorToMicroUsd(resumeText);
  const canResume =
    job !== null &&
    config?.featureAvailable === true &&
    cap !== null &&
    cap >= job.chargedMicroUsd &&
    cap <= config.maxApprovedMaxMicroUsd;

  return {
    confirmingCancel,
    isCancelling: cancel.isPending,
    askCancel: () => setConfirmingCancel(true),
    dismissCancel: () => setConfirmingCancel(false),
    confirmCancel: () => cancel.mutate(),
    resumeText,
    setResumeText: setTyped,
    canResume,
    isResuming: resume.isPending,
    resume: () => (canResume && cap !== null ? resume.mutate(cap) : undefined),
  };
}
