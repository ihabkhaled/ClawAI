import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { RepairRequest, RepairResponse, UseRepairSendResult } from '@/types';
import { logger } from '@/utilities';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendRepair(): UseRepairSendResult {
  const { t } = useTranslation();
  const { handOver, reportSendError } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: RepairRequest): Promise<RepairResponse> => {
      logger.info({
        component: 'repair',
        action: 'send-repair-start',
        message: 'Sending answer repair request',
        details: { repairTypes: data.repairTypes },
      });
      return chatRepository.repairMessage(data);
    },
    onSuccess: (data) => {
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'repair',
        action: 'send-repair-success',
        message: 'Repair started, polling for result',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error) => {
      logger.error({
        component: 'repair',
        action: 'send-repair-error',
        message: error.message,
      });
      reportSendError(error, t('repair.sendFailed'));
    },
  });

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
  };
}
