import { ChatDailyUsageKind } from '../../../generated/prisma';
import { runtimeV2MessageMetadataSchema } from '../types/runtime-v2-run.types';
import {
  type DailyUsageClient,
  type DailyUsageKey,
  type DailyUsageRequest,
  type UtcUsageDay,
} from '../types/daily-usage.types';

/** A runtime start's first message before its publication was confirmed. */
export function isUnpublishedRuntimeStart(metadata: unknown): boolean {
  const parsed = runtimeV2MessageMetadataSchema.safeParse(metadata);
  return parsed.success && parsed.data.runtimeV2.publicationState === 'pending';
}

export function utcUsageDay(at: Date): UtcUsageDay {
  const start = new Date(at);
  start.setUTCHours(0, 0, 0, 0);
  return { day: start.toISOString().slice(0, 10), start };
}

async function countStoredToday(
  client: DailyUsageClient,
  { userId, kind }: DailyUsageKey,
  start: Date,
): Promise<number> {
  return kind === ChatDailyUsageKind.CHAT
    ? client.chatThread.count({ where: { userId, createdAt: { gte: start } } })
    : client.chatMessage.count({
        where: { role: 'USER', createdAt: { gte: start }, thread: { userId } },
      });
}

/**
 * What the user has used today. The counter is the answer once it exists, because
 * it survives deletes. Before the first counted use of a day it is the rows stored
 * today, which also covers rows written before the counter existed.
 */
export async function readDailyUsage(
  client: DailyUsageClient,
  key: DailyUsageKey,
  at: Date = new Date(),
): Promise<number> {
  const { day, start } = utcUsageDay(at);
  const row = await client.chatDailyUsage.findUnique({
    where: { userId_day_kind: { userId: key.userId, day, kind: key.kind } },
  });
  return row === null ? countStoredToday(client, key, start) : row.used;
}

/**
 * Counts one use, or answers false when the day is already at its limit. Call it
 * BEFORE inserting the row, in the same transaction, while holding the user's
 * advisory lock for this kind: that lock is what makes the limit exact.
 */
export async function takeDailyUsage(
  client: DailyUsageClient,
  request: DailyUsageRequest,
): Promise<boolean> {
  const at = new Date();
  const used = await readDailyUsage(client, request, at);
  if (request.limit !== null && used >= request.limit) return false;
  const row = { userId: request.userId, day: utcUsageDay(at).day, kind: request.kind };
  await client.chatDailyUsage.upsert({
    where: { userId_day_kind: row },
    create: { ...row, used: used + 1 },
    update: { used: used + 1 },
  });
  return true;
}

/** Gives one use back, on the day it was counted. Only for work the user never got. */
export async function returnDailyUsage(
  client: DailyUsageClient,
  key: DailyUsageKey,
  countedAt: Date,
): Promise<void> {
  await client.chatDailyUsage.updateMany({
    where: {
      userId: key.userId,
      kind: key.kind,
      day: utcUsageDay(countedAt).day,
      used: { gt: 0 },
    },
    data: { used: { decrement: 1 } },
  });
}
