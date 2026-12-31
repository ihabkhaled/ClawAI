import { ReplyChoiceState } from '@/enums/reply-choice-state.enum';
import type { ChatMessage } from '@/types';

/** The user's choice on one answer of a comparison; null when nothing was picked or the feature is off. */
export function readReplyChoice(message: ChatMessage): ReplyChoiceState | null {
  const state = message.metadata?.['replyChoice'];
  return state === ReplyChoiceState.CHOSEN || state === ReplyChoiceState.NOT_CHOSEN ? state : null;
}

/** The server marks the answers that can be picked: the feature is on and no later message exists. */
export function canPickReply(message: ChatMessage): boolean {
  return message.metadata?.['canPickReply'] === true;
}

/** False only for an answer the user did not pick: the chat went on without it. */
export function isUsedReply(message: ChatMessage): boolean {
  return readReplyChoice(message) !== ReplyChoiceState.NOT_CHOSEN;
}
