import { and } from '@prisma/orm-postgres/orm-client';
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
    ? client.orm.public.ChatThread.where({ userId })
        .where((thread) => thread.createdAt.gte(start))
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total)
    : client.orm.public.ChatMessage.where({ role: 'USER' })
        .where((message) => and(message.createdAt.gte(start), message.thread.some({ userId })))
        .aggregate((agg) => ({ total: agg.count() }))
        .then(({ total }) => total);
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
  const row = await client.orm.public.ChatDailyUsage.where({
    userId: key.userId,
    day,
    kind: key.kind,
  }).first();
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
  await client.orm.public.ChatDailyUsage.upsert({
    create: { ...row, used: used + 1 },
    update: { used: used + 1 },
    conflictOn: ['userId', 'day', 'kind'],
  });
  return true;
}

/** Gives one use back, on the day it was counted. Only for work the user never got. */
export async function returnDailyUsage(
  client: DailyUsageClient,
  key: DailyUsageKey,
  countedAt: Date,
): Promise<void> {
  await client.orm.public.ChatDailyUsage.where({
    userId: key.userId,
    kind: key.kind,
    day: utcUsageDay(countedAt).day,
  })
    .where((usage) => usage.used.gt(0))
    .updateAndCount((usage, { fns }) => ({ used: fns.subtract(usage.used, 1) }));
}
