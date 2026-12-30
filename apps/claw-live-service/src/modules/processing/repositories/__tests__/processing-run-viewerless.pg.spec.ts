// Which runs `stopViewerless` ends, on REAL Postgres: only a database proves the relation filter of
// the one update. Skipped unless LIVE_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that
// has the live-service migrations applied (never the app's own database).

import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  LiveCapability,
  LiveMode,
  LiveRunStatus,
  LiveSessionState,
  LiveSourceKind,
  PrismaClient,
} from '../../../../generated/prisma';
import { LiveFailedRunRefundManager } from '../../../billing/managers/live-failed-run-refund.manager';
import { LiveBillingRepository } from '../../../billing/repositories/live-billing.repository';
import { RunLifecycleManager } from '../../managers/run-lifecycle.manager';
import { FencedRunWriter } from '../../services/fenced-run-writer.service';
import { RunReconcilerService } from '../../services/run-reconciler.service';
import { ProcessingRunRepository } from '../processing-run.repository';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ LIVE_WORKER_MAX_CONCURRENCY: 2, LIVE_ROLE: 'api' }) },
}));

const OWNER_URL = process.env['LIVE_PG_SPEC_OWNER_URL'] ?? '';
const HOUR = 3_600_000;

describe.skipIf(OWNER_URL === '')('viewerless runs on real Postgres', () => {
  let prisma: PrismaClient;
  let streamId = '';

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: OWNER_URL }) });
    const stream = await prisma.liveStream.create({
      data: {
        sourceKind: LiveSourceKind.FIXTURE,
        sourceUrl: 'fixture:live-demo',
        sourceIdentity: `qa-viewerless-${randomUUID()}`,
        accessScope: 'PUBLIC',
        capability: LiveCapability.AUDIO_VISION,
      },
    });
    streamId = stream.id;
  });

  afterAll(async () => {
    await prisma.liveViewerSession.deleteMany({ where: { streamId } });
    await prisma.liveProcessingRun.deleteMany({ where: { streamId } });
    await prisma.liveStream.deleteMany({ where: { id: streamId } });
    await prisma.$disconnect();
  });

  async function run(
    status: LiveRunStatus,
    sessions: LiveSessionState[],
    ageMs = HOUR,
  ): Promise<string> {
    const key = randomUUID();
    const made = await prisma.liveProcessingRun.create({
      data: {
        streamId,
        processingKey: key,
        activeKey: key,
        mode: LiveMode.AUDIO,
        pipelineVersion: 1,
        status,
        createdAt: new Date(Date.now() - ageMs),
      },
    });
    for (const state of sessions) {
      await prisma.liveViewerSession.create({
        data: {
          userId: `qa-viewer-${randomUUID()}`,
          streamId,
          runId: made.id,
          language: 'en',
          mode: LiveMode.AUDIO,
          state,
          policyVersion: 1,
        },
      });
    }
    return made.id;
  }

  const stored = (id: string) =>
    prisma.liveProcessingRun.findUniqueOrThrow({
      where: { id },
      select: { status: true, activeKey: true },
    });

  it('stops a live run with no open session and leaves every other run alone', async () => {
    const orphaned = [
      await run(LiveRunStatus.PENDING, []),
      await run(LiveRunStatus.ACTIVE, [LiveSessionState.DETACHED]),
      await run(LiveRunStatus.DELAYED, [LiveSessionState.DETACHED, LiveSessionState.DETACHED]),
    ];
    const kept = [
      await run(LiveRunStatus.PENDING, [], 1000),
      await run(LiveRunStatus.ACTIVE, [LiveSessionState.DETACHED, LiveSessionState.PAUSED]),
      await run(LiveRunStatus.ACTIVE, [LiveSessionState.EXHAUSTED]),
      await run(LiveRunStatus.ACTIVE, [LiveSessionState.CREDITS_REQUIRED]),
    ];
    const finished = await run(LiveRunStatus.ENDED, []);
    const repository = new ProcessingRunRepository(prisma as never);

    await repository.stopViewerless(new Date(Date.now() - 60_000));

    for (const id of orphaned) {
      await expect(stored(id)).resolves.toEqual({
        status: LiveRunStatus.STOPPING,
        activeKey: null,
      });
    }
    for (const id of kept) {
      expect((await stored(id)).activeKey).not.toBeNull();
    }
    expect((await stored(finished)).status).toBe(LiveRunStatus.ENDED);
  });

  it('ends a claimed run FAILED when no worker can be built, once, with the key freed', async () => {
    const id = await run(LiveRunStatus.PENDING, [LiveSessionState.ACTIVE], 24 * HOUR);
    const rabbit = { publish: vi.fn() };
    const events = { emit: vi.fn() };
    const lifecycle = new RunLifecycleManager(
      prisma as never,
      new FencedRunWriter(prisma as never),
      events as never,
      rabbit as never,
      new LiveFailedRunRefundManager(new LiveBillingRepository(prisma as never)),
    );
    const factory = { create: vi.fn().mockRejectedValue(new Error('no source')) };
    const reconciler = new RunReconcilerService(
      new ProcessingRunRepository(prisma as never),
      factory as never,
      lifecycle,
    );

    await reconciler.tick();
    await reconciler.tick();

    await expect(
      prisma.liveProcessingRun.findUniqueOrThrow({
        where: { id },
        select: { status: true, activeKey: true, failureCode: true, leaseOwner: true },
      }),
    ).resolves.toEqual({
      status: LiveRunStatus.FAILED,
      activeKey: null,
      failureCode: 'FAILED',
      leaseOwner: null,
    });
    const claimed = factory.create.mock.calls.filter(([claim]) => claim.id === id);
    expect(claimed).toHaveLength(1);
  });
});
