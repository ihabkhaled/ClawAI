import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchSummarizeReturn } from '@/types/deep-research-chat.types';
import { showToast } from '@/utilities';
import { resolveApiErrorMessage } from '@/utilities/api-error-message.utility';

/** "Summarize": the server writes a short version as a new message; the full report stays above. */
export function useDeepResearchSummarize(
  threadId: string,
  messageId: string,
): UseDeepResearchSummarizeReturn {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => deepResearchRepository.summarize(messageId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.threads.messagesAnyPage(threadId) });
    },
    onError: (error: unknown) => {
      showToast.error({
        title: t('common.error'),
        description: resolveApiErrorMessage(error, t, t('deepResearchChat.report.summaryFailed')),
      });
    },
  });
  return { summarize: () => mutation.mutate(), isSummarizing: mutation.isPending };
}
