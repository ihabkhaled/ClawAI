import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../../generated/prisma/client';
import { LiveSessionRepository } from '../live-session.repository';

// "Is this viewer still watching?" on REAL Postgres. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names
// the owner of a THROWAWAY database with the live-service migrations applied.

const OWNER_URL =
  process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'] ?? '';

describe.skipIf(OWNER_URL === '')('a running watch on Postgres', () => {
  let prisma: PrismaDatabase;

  beforeAll(() => {
    prisma = createPrismaDatabase(OWNER_URL);
  });

  afterAll(async () => {
    await prisma.close();
  });

  it('is the same viewer on the same stream with a run and a recent heartbeat, closed or not', async () => {
    const id = randomUUID();
    const stream = await prisma.orm.public.LiveStream.create({
      sourceKind: 'HLS',
      sourceUrl: 'https://example.test/a.m3u8',
      declaredHost: 'example.test',
      capability: 'AUDIO_VISION',
      sourceIdentity: id,
      accessScope: 'PUBLIC',
    });
    const run = await prisma.orm.public.LiveProcessingRun.create({
      streamId: stream.id,
      processingKey: id,
      mode: 'AUDIO',
      pipelineVersion: 1,
    });
    const userId = `user-${id}`;
    const session = await prisma.orm.public.LiveViewerSession.create({
      userId,
      streamId: stream.id,
      runId: run.id,
      language: 'en',
      mode: 'AUDIO',
      state: 'DETACHED',
      policyVersion: 1,
      lastHeartbeatAt: new Date(),
    });
    const repository = new LiveSessionRepository(prisma as never);
    const since = new Date(Date.now() - 30_000);
    await expect(repository.isStillWatching(userId, stream.id, since)).resolves.toBe(true);
    await expect(repository.isStillWatching('other', stream.id, since)).resolves.toBe(false);
    await expect(repository.isStillWatching(userId, 'other', since)).resolves.toBe(false);
    await prisma.orm.public.LiveViewerSession.where({ id: session.id }).updateFirst({
      lastHeartbeatAt: new Date(Date.now() - 60_000),
    });
    await expect(repository.isStillWatching(userId, stream.id, since)).resolves.toBe(false);
  });
});
