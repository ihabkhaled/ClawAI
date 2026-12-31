import { randomUUID } from 'node:crypto';

import type { PrismaService } from '../../prisma.service';

type Overrides = Record<string, unknown>;

export async function seedStream(
  prisma: PrismaService,
  overrides: Overrides = {},
): Promise<string> {
  const stream = await prisma.orm.public.LiveStream.create({
    sourceKind: 'YOUTUBE',
    sourceIdentity: `video:${randomUUID()}`,
    accessScope: 'public',
    sourceUrl: 'https://video.example.test/live',
    capability: 'AUDIO',
    title: 'A stream',
    ...overrides,
  });
  return stream.id;
}

export async function seedRun(
  prisma: PrismaService,
  streamId: string,
  overrides: Overrides = {},
): Promise<string> {
  const run = await prisma.orm.public.LiveProcessingRun.create({
    streamId,
    processingKey: `key:${randomUUID()}`,
    mode: 'AUDIO',
    pipelineVersion: 1,
    ...overrides,
  });
  return run.id;
}

export async function seedSession(
  prisma: PrismaService,
  streamId: string,
  overrides: Overrides = {},
): Promise<string> {
  const session = await prisma.orm.public.LiveViewerSession.create({
    userId: `user-${randomUUID()}`,
    streamId,
    language: 'en',
    mode: 'AUDIO',
    policyVersion: 1,
    ...overrides,
  });
  return session.id;
}

export async function seedEvent(
  prisma: PrismaService,
  runId: string,
  startAt: bigint,
  overrides: Overrides = {},
): Promise<string> {
  const event = await prisma.orm.public.LiveFeedEvent.create({
    runId,
    eventKey: randomUUID(),
    kind: 'SUMMARY',
    startAt,
    title: `card ${String(startAt)}`,
    body: 'body',
    ...overrides,
  });
  return event.id;
}
