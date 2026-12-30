import type { ReplyChoiceState } from '@/enums/reply-choice-state.enum';
import type { ChatMessage } from '@/types/chat.types';
import type { TranslateFunction } from '@/types/i18n.types';

export type ReplyChoiceResult = {
  threadId: string;
  chosenMessageId: string;
};

export type ReplyChoiceRowProps = {
  message: ChatMessage;
  t: TranslateFunction;
};

export type UseReplyChoiceReturn = {
  state: ReplyChoiceState | null;
  canPick: boolean;
  isSaving: boolean;
  choose: () => void;
};
