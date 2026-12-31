import { useMutation, useQueryClient } from '@tanstack/react-query';

import { ReplyChoiceState } from '@/enums/reply-choice-state.enum';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { ReplyChoiceRowProps, UseReplyChoiceReturn } from '@/types/reply-choice.types';
import { invalidateThreadMessages, logger, showToast } from '@/utilities';
import { canPickReply, readReplyChoice } from '@/utilities/reply-choice.utility';

export function useReplyChoice({ message, t }: ReplyChoiceRowProps): UseReplyChoiceReturn {
  const queryClient = useQueryClient();
  const { id, threadId } = message;
  const mutation = useMutation({
    mutationFn: () => chatRepository.chooseReply(threadId, id),
    onSuccess: () => {
      logger.info({
        component: 'chat',
        action: 'choose-reply',
        message: 'Reply chosen',
        details: { threadId },
      });
    },
    onError: (error: Error) => {
      showToast.apiError(error, t('replyChoice.failed'));
    },
    // After a refusal too: the chat went on in another tab, so the button must go.
    onSettled: () => {
      invalidateThreadMessages(queryClient, threadId);
    },
  });
  const state = readReplyChoice(message);
  return {
    state,
    canPick: canPickReply(message) && state !== ReplyChoiceState.CHOSEN,
    isSaving: mutation.isPending,
    choose: () => {
      mutation.mutate();
    },
  };
}
