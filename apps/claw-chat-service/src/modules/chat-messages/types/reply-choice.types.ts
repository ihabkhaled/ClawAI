import type { Prisma } from '../../../generated/prisma';

export type ReplyChoiceRequest = {
  userId: string;
  threadId: string;
  messageId: string;
};

export type ReplyChoiceResult = {
  threadId: string;
  chosenMessageId: string;
};

/** What the unused-reply lookup needs of Prisma: the client itself or a transaction. */
export type ReplyChoiceReader = Pick<Prisma.TransactionClient, 'chatMessage'>;

export type ComparisonLane = {
  groupId: string;
  isCompleted: boolean;
};
