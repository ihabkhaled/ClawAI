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
import { AdminOverviewRepository } from '../admin-overview.repository';

// Window queries are table-wide: this file alone dates its rows in 2090.
const SINCE = new Date('2090-01-01T00:00:00Z');
const TODAY = new Date('2090-01-02T00:00:00Z');

describe.skipIf(!specDatabaseUrl)('AdminOverviewRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: AdminOverviewRepository;
  let close: () => Promise<void>;
  let streamId: string;

  beforeAll(async () => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new AdminOverviewRepository(prisma);
    streamId = await seedStream(prisma, { title: 'Overview' });
  });

  afterAll(async () => close());

  it('lists live runs with their stream and counts their attached viewers', async () => {
    const runId = await seedRun(prisma, streamId, { status: 'ACTIVE', leaseOwner: 'replica-1' });
    const ended = await seedRun(prisma, streamId, { status: 'ENDED' });
    await seedSession(prisma, streamId, { runId, state: 'ACTIVE' });
    await seedSession(prisma, streamId, { runId, state: 'PAUSED' });
    await seedSession(prisma, streamId, { runId, state: 'DETACHED' });

    const runs = await repository.listActiveRuns();
    expect(runs.find((run) => run.id === runId)).toMatchObject({
      status: 'ACTIVE',
      leaseOwner: 'replica-1',
      stream: { title: 'Overview', sourceKind: 'YOUTUBE' },
    });
    expect(runs.map((run) => run.id)).not.toContain(ended);
    expect(await repository.viewersByRun([runId, ended])).toEqual(new Map([[runId, 2]]));
    expect(await repository.countActiveViewers()).toBeGreaterThanOrEqual(2);
  });

  it('counts failures and uncertain lines since a moment, and delayed runs', async () => {
    await seedRun(prisma, streamId, { status: 'FAILED', updatedAt: SINCE });
    await seedRun(prisma, streamId, { status: 'FAILED', updatedAt: new Date('2000-01-01') });
    const runId = await seedRun(prisma, streamId, { status: 'DELAYED' });
    await prisma.orm.public.LiveTranscriptSegment.create({
      runId,
      seq: 1,
      startAt: 0n,
      endAt: 1n,
      text: 't',
      uncertain: true,
      processedAt: SINCE,
    });

    expect(await repository.countFailedSince(SINCE)).toBe(1);
    expect(await repository.countUncertainSince(SINCE)).toBe(1);
    expect(await repository.countDelayed()).toBeGreaterThanOrEqual(1);
  });

  it('adds up calls, latency and money inside the window', async () => {
    const cost = (latencyMs: number, succeeded: boolean, createdAt: Date): Promise<unknown> =>
      prisma.orm.public.LiveProviderCost.create({
        idempotencyKey: randomUUID(),
        stage: 'STT',
        provider: 'p',
        costMicroUsd: 1_000n,
        latencyMs,
        succeeded,
        createdAt,
      });
    await cost(100, true, SINCE);
    await cost(300, false, TODAY);
    await cost(900, true, new Date('2000-01-01'));
    const charge = (kind: 'PAID' | 'FREE' | 'GRACE', seconds: number): Promise<unknown> =>
      prisma.orm.public.LiveUsageCharge.create({
        idempotencyKey: randomUUID(),
        userId: `user-${randomUUID()}`,
        kind,
        policyVersion: 1,
        seconds,
        microUsd: kind === 'PAID' ? 5_000n : 0n,
        createdAt: TODAY,
      });
    await charge('PAID', 60);
    await charge('FREE', 30);
    await charge('GRACE', 15);

    expect(await repository.stageStats(SINCE)).toEqual([
      { stage: 'STT', calls: 2, failed: 1, p50: 200, p95: 290 },
    ]);
    expect(await repository.moneyAggregates(SINCE, TODAY)).toEqual({
      providerCostMicroUsd: 2_000,
      todayCostMicroUsd: 1_000,
      revenueMicroUsd: 5_000,
      freeSeconds: 30,
      paidSeconds: 60,
      graceSeconds: 15,
      streamHours: 0,
    });
  });

  it('stops a running run once and frees its key', async () => {
    const activeKey = `key:${randomUUID()}`;
    const runId = await seedRun(prisma, streamId, { status: 'ACTIVE', activeKey });

    expect(await repository.stopRun(runId)).toBe(1);
    expect(await repository.findRun(runId)).toEqual({ id: runId, status: 'STOPPING' });
    expect(await repository.stopRun(runId)).toBe(0);
    expect(await repository.findRun('missing')).toBeNull();
    const row = await prisma.orm.public.LiveProcessingRun.where({ id: runId }).first();
    expect(row?.activeKey).toBeNull();
  });
});
