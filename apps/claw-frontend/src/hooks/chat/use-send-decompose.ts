import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { DecomposeRequest, DecomposeResponse, UseDecomposeSendResult } from '@/types';
import { logger } from '@/utilities';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendDecompose(): UseDecomposeSendResult {
  const { t } = useTranslation();
  const { handOver, reportSendError } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: DecomposeRequest): Promise<DecomposeResponse> => {
      logger.info({
        component: 'decompose',
        action: 'send-decompose-start',
        message: 'Sending task decomposition request',
        details: { maxSubTasks: data.maxSubTasks },
      });
      return chatRepository.decomposeTask(data);
    },
    onSuccess: (data) => {
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'decompose',
        action: 'send-decompose-success',
        message: 'Decomposition started, polling for result',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error) => {
      logger.error({
        component: 'decompose',
        action: 'send-decompose-error',
        message: error.message,
      });
      reportSendError(error, t('decompose.sendFailed'));
    },
  });

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
  };
}
