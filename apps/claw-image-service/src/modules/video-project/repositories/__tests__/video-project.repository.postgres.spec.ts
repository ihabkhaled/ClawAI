import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  NewProject,
  NewShotRow,
  VideoProjectWithShots,
} from '../../types/video-project-store.types';
import { VideoProjectRepository } from '../video-project.repository';

const HOUR_MS = 3_600_000;
const NOW = new Date();
const later = (ms: number = HOUR_MS): Date => new Date(NOW.getTime() + ms);
// Table-wide jobs are asked about dates no other spec file uses, so only this file's rows answer.
const LONG_AGO = new Date('1990-01-01T00:00:00Z');

const shot = (sceneId: string, extra: Partial<NewShotRow> = {}): NewShotRow => ({
  sceneId,
  position: 0,
  kind: 'FILMED',
  seconds: 4,
  quotedMicroUsd: 10,
  ...extra,
});

describe.skipIf(!specDatabaseUrl)('VideoProjectRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: VideoProjectRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new VideoProjectRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const draft = (extra: Partial<NewProject> = {}): NewProject => ({
    userId: randomUUID(),
    kind: 'MIXED',
    spec: { scenes: [1, 2] },
    shape: '16:9',
    height: 720,
    fps: 30,
    targetSeconds: 8,
    quotedMicroUsd: 100,
    quoteExpiresAt: later(),
    shots: [],
    ...extra,
  });
  const make = (extra: Partial<NewProject> = {}): Promise<VideoProjectWithShots> =>
    repository.create(draft(extra));
  const queued = async (extra: Partial<NewProject> = {}): Promise<VideoProjectWithShots> => {
    const project = await make(extra);
    await repository.confirmStart(project.id, project.userId, NOW, {
      perUserAtOnce: 100,
      freePerMonth: 100,
      freeSince: LONG_AGO,
    });
    return project;
  };
  const read = async (id: string): Promise<VideoProjectWithShots> => {
    const found = await repository.findById(id);
    if (found === null) throw new Error(`no project ${id}`);
    return found;
  };
  const patch = (id: string, data: { createdAt?: Date; confirmedAt?: Date }): PromiseLike<number> =>
    prisma.orm.public.VideoProject.where({ id }).updateAndCount(data);
  const oneShot = async (
    extra: Partial<NewShotRow> = {},
  ): Promise<{ project: VideoProjectWithShots; shotId: string }> => {
    const project = await make({ shots: [shot('s', extra)] });
    return { project, shotId: project.shots[0]?.id ?? '' };
  };
  const shotOf = async (projectId: string): Promise<VideoProjectWithShots['shots'][number]> => {
    const [first] = (await read(projectId)).shots;
    if (first === undefined) throw new Error('no shot');
    return first;
  };

  it('creates a project with its shots in order, keeping reused ones finished', async () => {
    const userId = randomUUID();
    const reused = { outputFileId: 'f1', outputBytes: 5, outputMs: 4000, keepUntil: later() };
    const project = await repository.create(
      draft({
        userId,
        title: 't',
        captions: true,
        shots: [
          shot('b', { position: 1, referenceFileIds: ['r1', 'r2'], provider: 'p', prompt: 'x' }),
          shot('a', { position: 0, reused }),
        ],
      }),
    );

    expect(project.spec).toEqual({ scenes: [1, 2] });
    expect(project).toMatchObject({ status: 'DRAFT', step: 'STORYBOARD', title: 't', payer: null });
    expect(project.quoteExpiresAt?.getTime()).toBe(later().getTime());
    const stored = await read(project.id);
    expect(stored.shots.map((row) => [row.sceneId, row.status])).toEqual([
      ['a', 'SETTLED'],
      ['b', 'PENDING'],
    ]);
    expect(stored.shots[0]).toMatchObject({ userId, outputFileId: 'f1', outputMs: 4000 });
    expect(stored.shots[1]?.referenceFileIds).toEqual(['r1', 'r2']);
    expect((await make()).shots).toEqual([]);
  });

  it('returns the first project for a repeated key, even when both arrive at once', async () => {
    const data = draft({ idempotencyKey: randomUUID(), shots: [shot('a')] });
    const [first, second] = await Promise.all([repository.create(data), repository.create(data)]);

    expect(second.id).toBe(first.id);
    expect((await repository.create(data)).id).toBe(first.id);
    expect(
      (await repository.findByKey(data.userId, data.idempotencyKey ?? ''))?.shots,
    ).toHaveLength(1);
    expect(await repository.findByKey(randomUUID(), data.idempotencyKey ?? '')).toBeNull();
    await expect(repository.create(draft({ shots: [shot('d'), shot('d')] }))).rejects.toThrow();
  });

  it('reads only the owner, lists newest first and pages after a row', async () => {
    const userId = randomUUID();
    const ids: string[] = [];
    for (let at = 0; at < 3; at += 1) {
      const { id } = await make({ userId });
      await patch(id, { createdAt: new Date(NOW.getTime() + at * 1000) });
      ids.unshift(id);
    }
    const [newest = '', middle = '', oldest = ''] = ids;
    const listed = async (take: number, after?: string): Promise<string[]> =>
      (await repository.listForUser(userId, take, after)).map((row) => row.id);

    expect(await listed(10)).toEqual(ids);
    expect(await listed(1, newest)).toEqual([middle]);
    expect(await listed(10, middle)).toEqual([oldest]);
    expect(await listed(10, oldest)).toEqual([]);
    expect(await listed(10, 'missing')).toEqual([]);
    expect((await repository.findByIdForUser(newest, userId))?.id).toBe(newest);
    expect(await repository.findByIdForUser(newest, randomUUID())).toBeNull();
    expect(await repository.findById('missing')).toBeNull();
  });

  it('starts only a draft of the owner with a live quote, inside the limits', async () => {
    const userId = randomUUID();
    const limits = { perUserAtOnce: 1, freePerMonth: 1, freeSince: LONG_AGO };
    const first = await make({ userId, payer: 'PLAN_FREE_COUNT' });
    const second = await make({ userId, payer: 'PLAN_FREE_COUNT' });
    const stale = await make({ userId, quoteExpiresAt: later(-HOUR_MS) });
    const start = (id: string, as: string = userId): Promise<string> =>
      repository.confirmStart(id, as, NOW, limits);

    expect(await start(first.id, randomUUID())).toBe('unchanged');
    expect(await start(stale.id)).toBe('unchanged');
    expect(await start(first.id)).toBe('started');
    expect(await start(first.id)).toBe('unchanged');
    expect(await start(second.id)).toBe('busy');
    expect(
      await repository.confirmStart(second.id, userId, NOW, { ...limits, perUserAtOnce: 2 }),
    ).toBe('freeUsed');
    expect(await read(first.id)).toMatchObject({ status: 'QUEUED' });
    expect((await read(first.id)).confirmedAt?.getTime()).toBe(NOW.getTime());
    expect(await repository.countActiveForUser(userId)).toBe(1);
    expect(await repository.countFreeSince(userId, LONG_AGO)).toBe(1);
    expect(await repository.countFreeSince(userId, later(24 * HOUR_MS))).toBe(0);
  });

  it('leases a project to one writer and lets only the holder move it', async () => {
    const { id } = await queued();
    expect(await repository.claimLease(id, 'a', NOW, 60)).toBe(true);
    expect(await repository.claimLease(id, 'b', NOW, 60)).toBe(false);
    expect(await repository.claimLease(id, 'a', NOW, 60)).toBe(true);
    expect(await read(id)).toMatchObject({ status: 'RUNNING', leaseOwner: 'a', resumeCount: 2 });
    expect((await read(id)).startedAt?.getTime()).toBe(NOW.getTime());
    expect(await repository.renewLease(id, 'b', NOW, 60)).toBe(false);
    expect(await repository.renewLease(id, 'a', NOW, 120)).toBe(true);
    expect((await read(id)).leaseExpiresAt?.getTime()).toBe(later(120_000).getTime());
    expect(await repository.advanceStep(id, 'b', NOW, 'STORYBOARD', 'SHOTS')).toBe(false);
    expect(await repository.advanceStep(id, 'a', NOW, 'STORYBOARD', 'SHOTS')).toBe(true);
    expect(await repository.advanceStep(id, 'a', NOW, 'STORYBOARD', 'SHOTS')).toBe(false);
    expect(await repository.setOutput(id, 'b', 'f', 1)).toBe(false);
    expect(await repository.setOutput(id, 'a', 'joined', 8000)).toBe(true);

    await repository.releaseLease(id, 'a');
    expect(await read(id)).toMatchObject({ leaseOwner: null, leaseExpiresAt: null });
    expect(await repository.claimLease(id, 'b', later(), 60)).toBe(true);
    const done = { status: 'COMPLETED' as const, outputFileId: 'out', shotsKeepUntil: later() };
    expect(await repository.finish(id, 'a', NOW, done)).toBe(false);
    expect(await repository.finish(id, 'b', NOW, done)).toBe(true);
    expect(await repository.finish(id, 'b', NOW, done)).toBe(false);
    expect(await read(id)).toMatchObject({ status: 'COMPLETED', leaseOwner: null, outputMs: null });
    expect(await repository.claimLease(id, 'b', later(), 60)).toBe(false);
  });

  it('stops a draft at once, asks a running one to stop and leaves a finished one', async () => {
    const stopped = await make();
    expect(await repository.requestStop(stopped.id, randomUUID(), NOW)).toBe(false);
    expect(await repository.requestStop(stopped.id, stopped.userId, NOW)).toBe(true);
    expect((await read(stopped.id)).status).toBe('STOPPED');
    expect(await repository.requestStop(stopped.id, stopped.userId, NOW)).toBe(false);

    const running = await queued();
    expect(await repository.requestStop(running.id, running.userId, NOW)).toBe(true);
    expect(await repository.requestStop(running.id, running.userId, later())).toBe(true);
    expect((await read(running.id)).stopRequestedAt?.getTime()).toBe(NOW.getTime());
  });

  it('closes expired drafts and finds the ones to close', async () => {
    const old = await make({ quoteExpiresAt: LONG_AGO });
    const cutoff = new Date(LONG_AGO.getTime() + 1000);
    expect((await repository.findExpiredDrafts(cutoff, 10)).map((row) => row.id)).toEqual([old.id]);
    expect(await repository.closeExpiredDraft(old.id, NOW)).toBe(true);
    expect(await repository.closeExpiredDraft(old.id, NOW)).toBe(false);
    expect(await read(old.id)).toMatchObject({ status: 'STOPPED', errorCode: 'EXPIRED' });
  });

  it('hands out waiting projects oldest first and gives each its place in the queue', async () => {
    const first = await queued();
    const second = await queued();
    await patch(first.id, { createdAt: LONG_AGO, confirmedAt: LONG_AGO });
    await patch(second.id, {
      createdAt: new Date(LONG_AGO.getTime() + 1),
      confirmedAt: new Date(LONG_AGO.getTime() + 1),
    });

    const [head, next] = await repository.findNeedingWorker(NOW, 2);
    expect([head?.id, next?.id]).toEqual([first.id, second.id]);
    expect(await repository.queuePositionOf(first.id, LONG_AGO)).toBe(1);
    expect(await repository.queuePositionOf(second.id, new Date(LONG_AGO.getTime() + 1))).toBe(2);
    expect(await repository.countQueued()).toBeGreaterThanOrEqual(2);
    await repository.claimLease(first.id, 'w', NOW, 60);
    expect((await repository.findNeedingWorker(NOW, 1))[0]?.id).toBe(second.id);
  });

  it('keeps the money book by adding up, and books one refund once', async () => {
    const { id, userId } = await make();
    await repository.incrementAssembleAttempts(id);
    await repository.incrementAssembleAttempts(id);
    await repository.addPlatformCost(id, 5);
    await repository.addPlatformCost(id, 7);
    await repository.addVendorCost(id, 3);
    await repository.addVendorCost(id, 4);
    await repository.recordMoney(id, 90, 10);
    expect(await read(id)).toMatchObject({
      assembleAttempts: 2,
      platformCostMicroUsd: 12,
      vendorCostMicroUsd: 7,
      chargedMicroUsd: 90,
      refundedMicroUsd: 10,
    });
    expect(await repository.recordRefund(id, 50, 'NO_VIDEO')).toBe(true);
    expect(await repository.recordRefund(id, 60, 'NO_VIDEO')).toBe(false);
    expect((await read(id)).refundedMicroUsd).toBe(50);
    expect(await repository.linkAssistantMessage(id, randomUUID(), 'm')).toBe(false);
    expect(await repository.linkAssistantMessage(id, userId, 'm')).toBe(true);
    expect(await repository.linkAssistantMessage(id, userId, 'n')).toBe(false);
    await expect(repository.addPlatformCost('missing', 1)).rejects.toThrow('VideoProject');
    await expect(repository.addVendorCost('missing', 1)).rejects.toThrow('VideoProject');
    await expect(repository.incrementAssembleAttempts('missing')).rejects.toThrow('VideoProject');
    await expect(repository.recordMoney('missing', 1, 1)).rejects.toThrow('VideoProject');
  });

  it('sums what the platform spent: its own costs plus the vendor cost of free videos', async () => {
    // A year no other row is made in, so the whole-table sums hold only these.
    const since = new Date('2090-01-01T00:00:00Z');
    expect(await repository.platformSpendMicroSince(since)).toBe(0);
    for (const payer of ['PLAN_FREE_COUNT', 'CREDIT']) {
      const { id } = await make({ payer });
      await repository.addPlatformCost(id, 10);
      await repository.addVendorCost(id, 1000);
      await patch(id, { createdAt: since });
    }

    expect(await repository.platformSpendMicroSince(since)).toBe(1020);
  });

  it('walks a shot through its states and settles its money exactly once', async () => {
    const provider = randomUUID();
    const { project, shotId } = await oneShot({ provider });
    expect(await repository.markRunning(shotId, NOW)).toBe(false);
    expect(await repository.claimShot(shotId)).toBe(true);
    expect(await repository.claimShot(shotId)).toBe(false);
    expect(await repository.setHold(shotId, 'early')).toBe(false);
    expect(await repository.setProviderOperation(shotId, 'early')).toBe(false);
    expect(await repository.markRunning(shotId, NOW)).toBe(true);
    expect(await repository.setProviderOperation(shotId, 'op')).toBe(true);
    expect(await repository.setHold(shotId, 'h1')).toBe(true);
    expect(await repository.countVendorShotsSince(provider, NOW)).toBe(1);
    expect(await repository.countVendorShotsSince(provider, later())).toBe(0);
    expect(await repository.settleShot(shotId, project.id, 40, 30)).toBe(false);
    const stored = {
      outputFileId: 'f',
      outputBytes: 9,
      outputMs: 4000,
      keepUntil: later(),
      vendorCostMicroUsd: 30,
      height: 1080,
    };
    expect(await repository.markStored(shotId, stored)).toBe(true);
    expect(await repository.reserveAgain(shotId, 'h2', later())).toBe(true);
    expect(await shotOf(project.id)).toMatchObject({
      status: 'STORED',
      attempts: 1,
      providerOperationId: 'op',
      holdReservationId: 'h2',
      height: 1080,
    });

    expect(await repository.settleShot(shotId, 'other-project', 40, 30)).toBe(false);
    expect(await repository.settleShot(shotId, project.id, 40, 30)).toBe(true);
    expect(await repository.settleShot(shotId, project.id, 40, 30)).toBe(false);
    expect((await read(project.id)).chargedMicroUsd).toBe(40);
    expect(await shotOf(project.id)).toMatchObject({ status: 'SETTLED', holdReservationId: null });
    expect(await repository.reserveAgain(shotId, 'h3', later())).toBe(false);
  });

  it('remakes a failed shot up to the cap, moves it down the ladder or skips it', async () => {
    const { project, shotId } = await oneShot();
    const fail = async (): Promise<void> => {
      await repository.claimShot(shotId);
      expect(await repository.takeHold(shotId, 'x', later(), 5)).toBe(false);
      expect(await repository.markFailed(shotId, 'BOOM')).toBe(true);
    };
    await fail();
    expect(await repository.remake(shotId, 1)).toBe(true);
    expect(await shotOf(project.id)).toMatchObject({
      status: 'PENDING',
      remakes: 1,
      errorCode: null,
    });
    await fail();
    expect(await repository.remake(shotId, 1)).toBe(false);
    const rung = { rung: 1, provider: 'q', model: 'm', priceKey: 'k', height: 480 };
    expect(await repository.nextRung(shotId, rung)).toBe(true);
    expect(await repository.nextRung(shotId, rung)).toBe(false);
    expect(await shotOf(project.id)).toMatchObject({ status: 'PENDING', ...rung });
    expect(await repository.takeHold(shotId, 'r', later(), 77)).toBe(true);
    expect(await shotOf(project.id)).toMatchObject({ status: 'HELD', quotedMicroUsd: 77 });
    expect(await repository.skip(shotId, 'GIVE_UP')).toBe(true);
    expect(await shotOf(project.id)).toMatchObject({
      status: 'SKIPPED',
      errorCode: 'GIVE_UP',
      holdReservationId: null,
    });
    const other = await oneShot();
    expect(await repository.skip(other.shotId)).toBe(true);
  });

  it('adds one drawn fallback per scene', async () => {
    const { project } = await oneShot();
    const from = { sceneId: 's', position: 0, seconds: 4, height: null };
    const first = await repository.createDrawnFallback(project.id, project.userId, from);
    const second = await repository.createDrawnFallback(project.id, project.userId, from);

    expect(first).toMatchObject({ kind: 'DRAWN', status: 'PENDING' });
    expect(second.id).toBe(first.id);
    expect((await read(project.id)).shots).toHaveLength(2);
  });

  it('finds kept shots whose time ran out and forgets their files', async () => {
    const reused = { outputFileId: 'gone', outputBytes: 1, outputMs: 1, keepUntil: LONG_AGO };
    const { project, shotId } = await oneShot({ reused });

    expect(await repository.findKeptShotsExpired(LONG_AGO, 10)).toEqual([
      { id: shotId, userId: project.userId, outputFileId: 'gone' },
    ]);
    expect(await repository.forgetPurgedShots([shotId])).toBe(1);
    expect(await shotOf(project.id)).toMatchObject({ outputFileId: null, keepUntil: null });
    expect(await repository.findKeptShotsExpired(LONG_AGO, 10)).toEqual([]);
  });

  it('exports the owner projects page by page, oldest first', async () => {
    const userId = randomUUID();
    const older = await make({ userId, shots: [shot('a')] });
    const newer = await make({ userId });
    await patch(older.id, { createdAt: LONG_AGO });
    await make();

    const first = await repository.exportPageForUser(userId, 1, NOW);
    expect(first.data.projects.map((row) => row.id)).toEqual([older.id]);
    expect(first.data.projects[0]?.shots).toHaveLength(1);
    expect(first.nextAfterId).toBe(older.id);
    const second = await repository.exportPageForUser(userId, 5, NOW, older.id);
    expect(second.data.projects.map((row) => row.id)).toEqual([newer.id]);
    expect(second.nextAfterId).toBeNull();
    expect((await repository.exportPageForUser(userId, 5, NOW, 'missing')).data.projects).toEqual(
      [],
    );
  });
});
