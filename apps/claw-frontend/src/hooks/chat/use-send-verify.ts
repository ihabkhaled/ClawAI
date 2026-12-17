import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { SendVerifyPayload, SendVerifyResult, UseSendVerifyResult } from '@/types';
import { logger } from '@/utilities';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendVerify(): UseSendVerifyResult {
  const { t } = useTranslation();
  const { handOver, reportSendError } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: SendVerifyPayload): Promise<SendVerifyResult> => {
      logger.info({
        component: 'verify',
        action: 'send-verify-start',
        message: 'Sending verify request',
        details: { maxRevisions: data.maxRevisions },
      });
      return chatRepository.sendVerify(data);
    },
    onSuccess: (data) => {
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'verify',
        action: 'send-verify-success',
        message: 'Verify started, polling for result',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error) => {
      logger.error({
        component: 'verify',
        action: 'send-verify-error',
        message: error.message,
      });
      reportSendError(error, t('verify.sendFailed'));
    },
  });

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
  };
}
