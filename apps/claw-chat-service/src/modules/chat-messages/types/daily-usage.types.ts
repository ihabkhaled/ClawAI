import { type ChatDailyUsageKind, type Prisma } from '../../../generated/prisma';

/** The tables the daily usage counter reads and writes; a transaction or the client itself. */
export type DailyUsageClient = Pick<
  Prisma.TransactionClient,
  'chatDailyUsage' | 'chatThread' | 'chatMessage'
>;

export type DailyUsageKey = {
  userId: string;
  kind: ChatDailyUsageKind;
};

export type DailyUsageRequest = DailyUsageKey & {
  /** Null is unlimited: the use is still counted. */
  limit: number | null;
};

export type UtcUsageDay = {
  day: string;
  start: Date;
};
