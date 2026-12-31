import { MessageRole } from '@/enums';
import type { ChatMessage } from '@/types';

/**
 * True when the newest row is a reply to an EARLIER message while the newest message still has none: a second send
 * cut the first answer, which was stored after it. The newest message is still being answered.
 */
export function isReplyToEarlierTurn(messages: readonly ChatMessage[]): boolean {
  const last = messages.at(-1);
  const answered = last?.metadata?.['sourceMessageId'];
  if (last?.role !== MessageRole.ASSISTANT || typeof answered !== 'string') {
    return false;
  }
  const latestUser = [...messages].reverse().find((row) => row.role === MessageRole.USER);
  return (
    latestUser !== undefined &&
    answered !== latestUser.id &&
    !messages.some((row) => row.metadata?.['sourceMessageId'] === latestUser.id)
  );
}
