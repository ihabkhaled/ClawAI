import { useMutation } from '@tanstack/react-query';

import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { SendRolePackPayload, SendRolePackResult, UseSendRolePackResult } from '@/types';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useSendRolePack(): UseSendRolePackResult {
  const { handOver, reportRefusal } = useDeepResearchHandover();
  const { mutate, isPending, isError, error, data } = useMutation<
    SendRolePackResult,
    Error,
    SendRolePackPayload
  >({
    mutationFn: (payload: SendRolePackPayload) => chatRepository.sendRolePack(payload),
    // A Deep research start lives in the thread page: no polling here.
    onSuccess: (answer) => {
      handOver(answer);
    },
    onError: reportRefusal,
  });

  return { mutate, isPending, isError, error: error ?? null, data: withoutDeepResearchStart(data) };
}
