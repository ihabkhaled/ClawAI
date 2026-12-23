import { useMutation, useQueryClient } from '@tanstack/react-query';

import { chatRepository } from '@/repositories/chat/chat.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseFileDeleteCardReturn } from '@/types/file-studio.types';
import { invalidateThreadMessages } from '@/utilities';

/**
 * The user's answer to "delete these files?". The server holds the list and its token, claims them once, and stores
 * the result on the message, so the card is re-read rather than guessed.
 */
export function useFileDeleteCard(messageId: string, threadId: string): UseFileDeleteCardReturn {
  const queryClient = useQueryClient();
  const { mutate, isPending, isError, isSuccess } = useMutation({
    mutationFn: (confirm: boolean) => chatRepository.answerFileDelete(messageId, confirm),
    onSettled: () => {
      invalidateThreadMessages(queryClient, threadId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.files.all });
    },
  });
  return {
    confirm: () => mutate(true),
    keep: () => mutate(false),
    isPending,
    isAnswered: isSuccess,
    failed: isError,
  };
}
