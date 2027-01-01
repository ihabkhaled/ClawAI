import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  seedRun,
  seedSession,
  seedStream,
} from '../../../../infrastructure/database/prisma/__tests__/support/live-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LiveSessionRepository } from '../live-session.repository';

describe.skipIf(!specDatabaseUrl)('LiveSessionRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: LiveSessionRepository;
  let close: () => Promise<void>;
  let streamId: string;
  let runId: string;

  beforeAll(async () => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new LiveSessionRepository(prisma);
    streamId = await seedStream(prisma, { capability: 'AUDIO_VISION' });
    runId = await seedRun(prisma, streamId, { status: 'ACTIVE', processedMediaSeconds: 42 });
  });

  afterAll(async () => close());

  const input = (userId: string) => ({
    userId,
    streamId,
    language: 'en',
    mode: 'AUDIO' as const,
    policyVersion: 1,
  });
  const seed = (overrides: Record<string, unknown> = {}): Promise<string> =>
    seedSession(prisma, streamId, { runId, ...overrides });

  it('never opens more than the limit, even when asked at once', async () => {
    const userId = `user-${randomUUID()}`;
    const made = await Promise.all(
      [1, 2, 3, 4].map(() => repository.createWithinLimit(input(userId), 2)),
    );

    expect(made.filter((row) => row !== null)).toHaveLength(2);
    expect(await repository.countOpen(userId)).toBe(2);
  });

  it('reads a session for its owner and reads the stream and run facts', async () => {
    const userId = `user-${randomUUID()}`;
    const session = await repository.create(input(userId));

    expect((await repository.findOwned(session.id, userId))?.id).toBe(session.id);
    expect(await repository.findOwned(session.id, 'other')).toBeNull();
    expect((await repository.findById(session.id))?.userId).toBe(userId);
    expect(await repository.findStreamCapability(streamId)).toBe('AUDIO_VISION');
    expect(await repository.findStreamCapability('missing')).toBeNull();
    expect(await repository.findRun(runId)).toMatchObject({
      status: 'ACTIVE',
      processedMediaSeconds: 42,
    });
  });

  it('applies a heartbeat only from the state and media position it was computed on', async () => {
    const id = await seed({ state: 'ACTIVE', pendingSeconds: 5, accruedMediaSeconds: 10 });
    const at = new Date('2026-03-01T00:00:00Z');
    const write = {
      expectedState: 'ACTIVE' as const,
      state: 'PAUSED' as const,
      lastHeartbeatAt: at,
      lastPlaybackAt: 7_000n,
      pendingIncrement: 3,
      media: { from: 10, to: 13 },
    };

    expect(await repository.recordHeartbeat(id, write)).toBe(true);
    expect(await repository.findById(id)).toMatchObject({
      state: 'PAUSED',
      lastHeartbeatAt: at,
      lastPlaybackAt: 7_000n,
      pendingSeconds: 8,
      accruedMediaSeconds: 13,
    });
    expect(await repository.recordHeartbeat(id, write)).toBe(false);
    expect(
      await repository.recordHeartbeat(id, {
        ...write,
        expectedState: 'PAUSED',
        pendingIncrement: 0,
        media: undefined,
      }),
    ).toBe(true);
    expect((await repository.findById(id))?.pendingSeconds).toBe(8);
  });

  it('accrues summary media once', async () => {
    const id = await seed({ summary: true, accruedMediaSeconds: 0 });

    expect(await repository.accrueSummaryMedia(id, { from: 0, to: 25 })).toBe(true);
    expect(await repository.accrueSummaryMedia(id, { from: 0, to: 25 })).toBe(false);
    expect(await repository.findById(id)).toMatchObject({
      pendingSeconds: 25,
      accruedMediaSeconds: 25,
    });
  });

  it('approves, touches, switches and closes only while the session is open', async () => {
    const id = await seed({ state: 'CREDITS_REQUIRED' });
    const at = new Date('2026-03-02T00:00:00Z');
    await repository.approve(id, at, 9_000n, true);
    await repository.updateLanguage(id, 'ar');
    await repository.touch(id, at, 11n);
    await repository.switchRun(id, 'SMART_AUTO', runId);

    expect(await repository.findById(id)).toMatchObject({
      state: 'ACTIVE',
      paidApprovedAt: at,
      spendingCapMicroUsd: 9_000n,
      language: 'ar',
      lastPlaybackAt: 11n,
      mode: 'SMART_AUTO',
      accruedMediaSeconds: 0,
    });
    expect(await repository.markDetached(id, at)).toBe(true);
    expect(await repository.markDetached(id, at)).toBe(false);
    await repository.touch(id, new Date('2027-01-01'), 99n);
    await repository.approve(id, new Date('2027-01-01'), null, true);
    expect(await repository.findById(id)).toMatchObject({
      state: 'DETACHED',
      lastPlaybackAt: 11n,
      paidApprovedAt: at,
    });
    await expect(repository.updateLanguage('missing', 'en')).rejects.toThrow('LiveViewerSession');
    await expect(repository.switchRun('missing', 'AUDIO', runId)).rejects.toThrow();
  });

  it('knows a watch is still running, and which open sessions went quiet', async () => {
    const userId = `user-${randomUUID()}`;
    const quiet = await seed({ userId, lastHeartbeatAt: new Date('2000-01-01'), state: 'ACTIVE' });
    const neverBeat = await seed({ startedAt: new Date('2000-01-01'), state: 'PAUSED' });

    expect(await repository.isStillWatching(userId, streamId, new Date('1999-01-01'))).toBe(true);
    expect(await repository.isStillWatching(userId, streamId, new Date('2001-01-01'))).toBe(false);
    const stale = (await repository.findStale(new Date('2001-01-01'), 100)).map((row) => row.id);
    expect(stale).toEqual(expect.arrayContaining([quiet, neverBeat]));
  });
});
