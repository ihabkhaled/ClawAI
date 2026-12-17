import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchStopReturn } from '@/types/deep-research-chat.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';

/** Stop writing: the sections already written stay and the report is marked partial. */
export function useDeepResearchStop(
  jobId: string,
  threadId: string,
  messageId: string,
): UseDeepResearchStopReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => deepResearchRepository.stopWriting(messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.deepResearch.job(jobId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.threads.messagesAnyPage(threadId) });
    },
    onError: (error: unknown) => {
      showToast.error({
        title: t('common.error'),
        description: resolveApiErrorMessage(error, t, t('deepResearchChat.card.stopFailed')),
      });
    },
  });
  return { stop: () => mutation.mutate(), isStopping: mutation.isPending };
}
