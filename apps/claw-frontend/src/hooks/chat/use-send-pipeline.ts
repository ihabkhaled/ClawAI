import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { SendPipelinePayload, SendPipelineResult, UseSendPipelineResult } from '@/types';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendPipeline(): UseSendPipelineResult {
  const { handOver, reportRefusal } = useDeepResearchHandover();
  const { mutate, isPending, isError, error, data } = useMutation<
    SendPipelineResult,
    Error,
    SendPipelinePayload
  >({
    mutationFn: (payload: SendPipelinePayload) => chatRepository.sendPipeline(payload),
    // A Deep research start lives in the thread page: no polling here.
    onSuccess: (answer) => {
      handOver(answer);
    },
    onError: reportRefusal,
  });

  return { mutate, isPending, isError, error: error ?? null, data: withoutDeepResearchStart(data) };
}
