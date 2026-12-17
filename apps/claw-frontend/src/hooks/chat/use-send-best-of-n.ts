import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { BestOfNRequest, BestOfNResponse, UseBestOfNSendResult } from '@/types';
import { logger } from '@/utilities';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendBestOfN(): UseBestOfNSendResult {
  const { t } = useTranslation();
  const { handOver, reportSendError } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: BestOfNRequest): Promise<BestOfNResponse> => {
      logger.info({
        component: 'best-of-n',
        action: 'send-best-of-n-start',
        message: 'Sending Best-of-N generation request',
        details: { n: data.n },
      });
      return chatRepository.bestOfNMessage(data);
    },
    onSuccess: (data) => {
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'best-of-n',
        action: 'send-best-of-n-success',
        message: 'Best-of-N started, polling for result',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error) => {
      logger.error({
        component: 'best-of-n',
        action: 'send-best-of-n-error',
        message: error.message,
      });
      reportSendError(error, t('bestOfN.sendFailed'));
    },
  });

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
  };
}
