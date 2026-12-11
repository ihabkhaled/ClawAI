import type { ChatMessage, ChatThread } from '../../../generated/prisma';
import type { LlmResponse, MessageRoutedData } from './execution.types';
import type { MessageCompletedOutcomeOverrides } from './message-completed-outcome.types';

export type MessageCompletedEventInput = {
  payload: MessageRoutedData;
  assistantMessage: ChatMessage;
  llmResponse: LlmResponse;
  thread: ChatThread | null;
  messages: ChatMessage[];
  outcomeOverrides?: MessageCompletedOutcomeOverrides;
};
