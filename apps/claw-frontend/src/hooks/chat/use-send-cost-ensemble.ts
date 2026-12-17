import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type {
  SendCostEnsemblePayload,
  SendCostEnsembleResult,
  UseSendCostEnsembleResult,
} from '@/types';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendCostEnsemble(): UseSendCostEnsembleResult {
  const { handOver, reportRefusal } = useDeepResearchHandover();
  const { mutate, data, isPending, isError } = useMutation<
    SendCostEnsembleResult,
    Error,
    SendCostEnsemblePayload
  >({
    mutationFn: (payload) => chatRepository.sendCostEnsemble(payload),
    // A Deep research start lives in the thread page: no polling here.
    onSuccess: (answer) => {
      handOver(answer);
    },
    onError: reportRefusal,
  });

  return {
    send: mutate,
    result: withoutDeepResearchStart(data),
    isPending,
    isError,
  };
}
