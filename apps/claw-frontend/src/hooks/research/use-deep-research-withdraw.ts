import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchWithdrawReturn } from '@/types/deep-research-disclosure.types';
import { showToast } from '@/utilities/toast.utility';

/** Withdrawing the privacy consent of one job, after a confirmation. */
export function useDeepResearchWithdraw(jobId: string): UseDeepResearchWithdrawReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: () => deepResearchRepository.withdrawConsent(jobId),
    onSuccess: () => setOpen(false),
    onError: (error: unknown) => {
      setOpen(false);
      showToast.apiError(error, t('deepResearch.disclosure.withdrawFailed'), { translate: t });
    },
    // Whatever the answer, the job is read again: it may have moved on.
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(jobId) }),
  });
  return {
    open,
    setOpen,
    withdraw: () => mutation.mutate(),
    isWithdrawing: mutation.isPending,
  };
}
