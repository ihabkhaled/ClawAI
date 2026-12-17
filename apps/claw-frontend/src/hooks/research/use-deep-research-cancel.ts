import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchCancelReturn } from '@/types/deep-research-chat.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';

/** Cancel with a confirmation. A cancel before the first search costs nothing (the server decides). */
export function useDeepResearchCancel(jobId: string): UseDeepResearchCancelReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: () => deepResearchRepository.cancel(jobId),
    onSuccess: () => {
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(jobId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.eligibility() });
    },
    onError: (error: unknown) => {
      showToast.error({
        title: t('common.error'),
        description: resolveApiErrorMessage(error, t, t('deepResearchChat.cancel.failed')),
      });
    },
  });
  return {
    open,
    setOpen,
    cancel: () => mutation.mutate(),
    isCancelling: mutation.isPending,
  };
}
