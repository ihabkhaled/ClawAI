import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { ConsensusRequest, ConsensusResponse, UseConsensusSendResult } from '@/types';
import { logger } from '@/utilities';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendConsensus(): UseConsensusSendResult {
  const { t } = useTranslation();
  const { handOver, reportSendError } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: ConsensusRequest): Promise<ConsensusResponse> => {
      logger.info({
        component: 'consensus',
        action: 'send-consensus-start',
        message: 'Sending consensus request',
        details: { modelCount: data.models.length },
      });
      return chatRepository.sendConsensus(data);
    },
    onSuccess: (data) => {
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'consensus',
        action: 'send-consensus-success',
        message: 'Consensus started, polling for synthesis',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error) => {
      logger.error({
        component: 'consensus',
        action: 'send-consensus-error',
        message: error.message,
      });
      reportSendError(error, t('consensus.sendFailed'));
    },
  });

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
  };
}
