import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  seedEvent,
  seedRun,
  seedSession,
  seedStream,
} from '../../../../infrastructure/database/prisma/__tests__/support/live-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LiveBillingRepository } from '../live-billing.repository';

describe.skipIf(!specDatabaseUrl)('LiveBillingRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: LiveBillingRepository;
  let close: () => Promise<void>;
  let streamId: string;

  beforeAll(async () => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new LiveBillingRepository(prisma);
    streamId = await seedStream(prisma);
  });

  afterAll(async () => close());

  const session = (id: string) => prisma.orm.public.LiveViewerSession.where({ id }).first();

  it('writes a charge once, inside the transaction that commits it', async () => {
    const idempotencyKey = randomUUID();
    const charge = {
      idempotencyKey,
      userId: `user-${randomUUID()}`,
      sessionId: 'session-x',
      runId: 'run-x',
      kind: 'FREE' as const,
      policyVersion: 1,
      seconds: 30,
      microUsd: 0n,
      reservationId: null,
    };
    await expect(
      repository.transaction(async (tx) => {
        await repository.createCharge(tx, charge);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    expect(await repository.findCharge(idempotencyKey)).toBeNull();

    await repository.transaction((tx) => repository.createCharge(tx, charge));
    expect((await repository.findCharge(idempotencyKey))?.seconds).toBe(30);
    expect(await repository.findFreeCharges('session-x', 'run-x')).toHaveLength(1);
    await expect(
      repository.transaction((tx) => repository.createCharge(tx, charge)),
    ).rejects.toThrow();
  });

  it('keeps one month per user and never takes or gives back past the bounds', async () => {
    const userId = `user-${randomUUID()}`;
    const month = '2026-05';
    const first = await repository.ensureMonth(userId, month);
    expect((await repository.ensureMonth(userId, month)).id).toBe(first.id);

    const take = (seconds: number): Promise<boolean> =>
      repository.transaction((tx) => repository.takeFreeSeconds(tx, userId, month, seconds, 100));
    expect(await take(80)).toBe(true);
    expect(await take(30)).toBe(false);
    await repository.transaction((tx) => repository.giveBackFreeSeconds(tx, userId, month, 50));
    await repository.transaction((tx) => repository.giveBackFreeSeconds(tx, userId, month, 500));
    expect((await repository.findMonth(userId, month))?.freeSecondsUsed).toBe(30);
  });

  it('adds paid seconds whether or not the month exists yet', async () => {
    const userId = `user-${randomUUID()}`;
    const add = (seconds: number): Promise<void> =>
      repository.transaction((tx) => repository.addPaidSeconds(tx, userId, '2026-06', seconds));
    await add(60);
    await add(15);

    expect((await repository.findMonth(userId, '2026-06'))?.paidSeconds).toBe(75);
  });

  it('advances a block once and stops a session without touching a closed one', async () => {
    const runId = await seedRun(prisma, streamId);
    const id = await seedSession(prisma, streamId, { runId, pendingSeconds: 90, state: 'ACTIVE' });
    const closed = await seedSession(prisma, streamId, {
      runId,
      state: 'DETACHED',
      pendingSeconds: 7,
      summary: true,
    });
    const advance = {
      sessionId: id,
      expectedBlockIndex: 0,
      seconds: 60,
      state: 'GRACE' as const,
      spentMicroUsd: 500n,
    };

    expect(await repository.transaction((tx) => repository.advanceSession(tx, advance))).toBe(true);
    expect(await repository.transaction((tx) => repository.advanceSession(tx, advance))).toBe(
      false,
    );
    expect(await session(id)).toMatchObject({
      pendingSeconds: 30,
      billedSeconds: 60,
      nextBlockIndex: 1,
      spentMicroUsd: 500n,
      state: 'GRACE',
    });
    expect(await repository.setSessionState(id, 'ACTIVE', 'PAUSED')).toBe(false);
    expect(await repository.setSessionState(id, 'GRACE', 'ACTIVE')).toBe(true);
    await repository.stopSession(id, 'EXHAUSTED');
    await repository.stopSession(closed, 'EXHAUSTED');
    expect(await session(id)).toMatchObject({ state: 'EXHAUSTED', pendingSeconds: 0 });
    expect(await session(closed)).toMatchObject({ state: 'DETACHED', pendingSeconds: 7 });
    await repository.dropPendingSeconds(closed);
    expect((await session(closed))?.pendingSeconds).toBe(0);
    const sessions = await repository.findRunSessions(runId);
    expect(sessions).toEqual(expect.arrayContaining([{ id: closed, summary: true }]));
  });

  it('knows whether a run delivered a summary', async () => {
    const runId = await seedRun(prisma, streamId);
    await seedEvent(prisma, runId, 1n, { kind: 'GAP' });
    expect(await repository.runDeliveredSummary(runId)).toBe(false);
    await seedEvent(prisma, runId, 2n, { kind: 'REPORT' });
    expect(await repository.runDeliveredSummary(runId)).toBe(true);
  });

  it('opens one grace window per exhaustion', async () => {
    const userId = `user-${randomUUID()}`;
    await repository.ensureBillingState(userId);
    await repository.ensureBillingState(userId);
    const now = new Date('2026-07-01T00:00:00Z');

    expect(await repository.startGrace(userId, now)).toBe(true);
    expect(await repository.startGrace(userId, now)).toBe(false);
    expect(await repository.findBillingState(userId)).toMatchObject({
      graceConsumed: true,
      graceStartedAt: now,
    });
    await repository.resetGrace(userId);
    expect(await repository.findBillingState(userId)).toMatchObject({
      graceConsumed: false,
      graceStartedAt: null,
    });
  });
});
