import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type {
  EscalationChainRequest,
  EscalationChainResponse,
  UseEscalationSendResult,
} from '@/types';
import { logger } from '@/utilities';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendEscalationChain(): UseEscalationSendResult {
  const { t } = useTranslation();
  const { handOver, reportSendError } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: EscalationChainRequest): Promise<EscalationChainResponse> => {
      logger.info({
        component: 'escalation',
        action: 'send-escalation-start',
        message: 'Sending escalation chain request',
        details: { chainLength: data.chain.length },
      });
      return chatRepository.sendEscalationChain(data);
    },
    onSuccess: (data) => {
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'escalation',
        action: 'send-escalation-success',
        message: 'Escalation chain started, polling for result',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error) => {
      logger.error({
        component: 'escalation',
        action: 'send-escalation-error',
        message: error.message,
      });
      reportSendError(error, t('escalation.sendFailed'));
    },
  });

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
  };
}
