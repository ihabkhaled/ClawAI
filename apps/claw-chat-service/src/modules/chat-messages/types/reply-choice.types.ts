import type { PrismaSession } from '../../../generated/prisma/client';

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
export type ReplyChoiceReader = Pick<PrismaSession, 'orm'>;

/** Which replies are looked at: those of these threads, and only of this owner when one is given. */
export type ReplyScope = {
  threadIds: readonly string[];
  ownerUserId?: string;
};

export type ComparisonLane = {
  groupId: string;
  isCompleted: boolean;
};
