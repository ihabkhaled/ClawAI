import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaClient } from '../../../../generated/prisma';
import { LiveSessionRepository } from '../live-session.repository';

// "Is this viewer still watching?" on REAL Postgres. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names
// the owner of a THROWAWAY database with the live-service migrations applied.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';

describe.skipIf(OWNER_URL === '')('a running watch on Postgres', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: OWNER_URL }) });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('is the same viewer on the same stream with a run and a recent heartbeat, closed or not', async () => {
    const id = randomUUID();
    const stream = await prisma.liveStream.create({
      data: {
        sourceKind: 'HLS',
        sourceUrl: 'https://example.test/a.m3u8',
        declaredHost: 'example.test',
        capability: 'AUDIO_VISION',
        sourceIdentity: id,
        accessScope: 'PUBLIC',
      },
    });
    const run = await prisma.liveProcessingRun.create({
      data: { streamId: stream.id, processingKey: id, mode: 'AUDIO', pipelineVersion: 1 },
    });
    const userId = `user-${id}`;
    const session = await prisma.liveViewerSession.create({
      data: {
        userId,
        streamId: stream.id,
        runId: run.id,
        language: 'en',
        mode: 'AUDIO',
        state: 'DETACHED',
        policyVersion: 1,
        lastHeartbeatAt: new Date(),
      },
    });
    const repository = new LiveSessionRepository(prisma as never);
    const since = new Date(Date.now() - 30_000);
    await expect(repository.isStillWatching(userId, stream.id, since)).resolves.toBe(true);
    await expect(repository.isStillWatching('other', stream.id, since)).resolves.toBe(false);
    await expect(repository.isStillWatching(userId, 'other', since)).resolves.toBe(false);
    await prisma.liveViewerSession.update({
      where: { id: session.id },
      data: { lastHeartbeatAt: new Date(Date.now() - 60_000) },
    });
    await expect(repository.isStillWatching(userId, stream.id, since)).resolves.toBe(false);
  });
});
