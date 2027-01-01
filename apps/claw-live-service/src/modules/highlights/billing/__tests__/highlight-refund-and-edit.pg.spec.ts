import {
  openPgDatabase,
  type PgDatabase,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { HighlightErrorCode } from '@claw/shared-types';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { testWorkerToken } from '../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { highlightWorkerDatabaseUrl } from '../../../../common/utilities/highlight-worker-db.utility';
import { seedJob } from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightWorkerRoleRepository } from '../../gateway/repositories/highlight-worker-role.repository';
import { HighlightWorkerRoleService } from '../../gateway/services/highlight-worker-role.service';
import { HighlightClipEditRepository } from '../../jobs/repositories/highlight-clip-edit.repository';
import { HighlightClipEditQueueRepository } from '../../render/repositories/highlight-clip-edit-queue.repository';
import { HighlightRenderRepository } from '../../render/repositories/highlight-render.repository';
import { HighlightRefundRepository } from '../repositories/highlight-refund.repository';

// ADR-280 on REAL Postgres: the trigger that books a refund, one winner per refund attempt, the
// re-cut limits under concurrency, and the worker's role on the re-cut queue. Skipped unless
// HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database with the live-service
// migrations applied (never the app's own database): it empties the highlight tables.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const token = testWorkerToken();

const client = (connectionString: string): PgDatabase => openPgDatabase(connectionString);

let owner: PgDatabase;
let worker: PgDatabase;

function workerUrl(): string {
  const url = new URL(OWNER_URL);
  url.username = 'claw_highlight_worker';
  url.password = '';
  return highlightWorkerDatabaseUrl(url.toString(), token);
}

async function jobWithSpend(): Promise<string> {
  const jobId = await seedJob(owner, { status: 'RUNNING' });
  for (const [kind, key] of [
    ['FIXED', `hl:${jobId}:analysis:0-600`],
    ['MODEL', `hlm:${jobId}:judge`],
  ] as const) {
    await owner.orm.public.HighlightSpendReservation.create({
      jobId,
      userId: 'user-1',
      kind,
      reservationKey: key,
      activeKey: key,
      generation: 1,
      reservedMicroUsd: 100n,
    });
  }
  return jobId;
}

async function addClip(jobId: string, rank = 1): Promise<string> {
  const candidate = await owner.orm.public.HighlightCandidate.create({
    jobId,
    candidateKey: randomUUID(),
    startMs: 10_000,
    endMs: 40_000,
    category: 'CLUTCH',
    reason: 'r',
  });
  const clip = await owner.orm.public.HighlightClip.create({
    jobId,
    candidateId: candidate.id,
    rank,
    startMs: 10_000,
    endMs: 40_000,
    category: 'CLUTCH',
    status: 'READY',
    language: 'en',
  });
  return clip.id;
}

const fail = (jobId: string): Promise<unknown> =>
  owner.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ status: 'FAILED' });

const refunds = (jobId: string) => owner.orm.public.HighlightJobRefund.where({ jobId }).all();

const edit = (jobId: string, clipId: string, userId = 'user-1') => ({
  jobId,
  clipId,
  userId,
  startMs: 12_000,
  endMs: 30_000,
  aspect: 'SQUARE' as const,
  framing: 'FILL' as const,
  captions: true,
});

describe.skipIf(OWNER_URL === '')('refunds and re-cuts on real Postgres', () => {
  beforeAll(async () => {
    owner = client(OWNER_URL);
    const role = new HighlightWorkerRoleService(new HighlightWorkerRoleRepository(owner as never));
    await expect(role.provision(token, 10)).resolves.toBe(true);
    worker = client(workerUrl());
  }, 60_000);

  beforeEach(async () => {
    await owner.orm.public.HighlightJob.where((row) => row.id.isNotNull()).deleteAndCount();
    await owner.orm.public.HighlightJobRefund.where((row) =>
      row.jobId.isNotNull(),
    ).deleteAndCount();
    await owner.orm.public.LiveOwedCharge.where((row) =>
      row.chargeKey.isNotNull(),
    ).deleteAndCount();
  });

  afterAll(async () => {
    await worker?.close();
    await owner?.close();
  });

  it('books one refund, with every hold, when a job fails with no clip', async () => {
    const jobId = await jobWithSpend();

    await fail(jobId);
    await owner.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ status: 'RUNNING' });
    await fail(jobId);

    const [row, ...more] = await refunds(jobId);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ userId: 'user-1', completedAt: null, refundedMicroUsd: null });
    expect(row?.holds).toEqual(
      expect.arrayContaining([
        { kind: 'FIXED', reservationKey: `hl:${jobId}:analysis:0-600` },
        { kind: 'MODEL', reservationKey: `hlm:${jobId}:judge` },
      ]),
    );
  });

  it.each(['CANCELLED', 'COMPLETED'] as const)('books nothing for a %s job', async (status) => {
    const jobId = await jobWithSpend();

    await owner.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ status });

    await expect(refunds(jobId)).resolves.toEqual([]);
  });

  it('books nothing when the job delivered a video', async () => {
    const jobId = await jobWithSpend();
    const clipId = await addClip(jobId);
    await owner.orm.public.HighlightRendition.create({
      clipId,
      aspect: 'PORTRAIT',
      status: 'READY',
      videoAssetId: 'asset-1',
    });

    await fail(jobId);

    await expect(refunds(jobId)).resolves.toEqual([]);
  });

  it('keeps the refund when the job is deleted afterwards', async () => {
    const jobId = await jobWithSpend();
    await fail(jobId);

    await owner.orm.public.HighlightJob.where({ id: jobId }).deleteFirst();

    await expect(refunds(jobId)).resolves.toHaveLength(1);
  });

  it('gives one attempt to one replica, and cancels what is still owed', async () => {
    const jobId = await jobWithSpend();
    await fail(jobId);
    const repository = new HighlightRefundRepository(owner as never);
    const [row] = await repository.findDue(new Date(Date.now() + 1000), 5);
    const later = new Date(Date.now() + 60_000);

    const claims = await Promise.all([
      repository.claim(row!, later),
      repository.claim(row!, later),
    ]);

    expect(claims.filter(Boolean)).toHaveLength(1);
    await owner.orm.public.LiveOwedCharge.create({
      chargeKey: `hlm:${jobId}:judge`,
      userId: 'user-1',
      surface: 'HIGHLIGHT_MODELS',
      nextAttemptAt: new Date(),
    });
    await repository.cancelOwed([`hlm:${jobId}:judge`]);
    await expect(owner.orm.public.LiveOwedCharge.all()).resolves.toEqual([
      expect.objectContaining({ outcome: 'NOTHING_DUE', settledAt: expect.any(Date) }),
    ]);
  });

  it('queues one re-cut of a clip however many requests arrive together', async () => {
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    const clipId = await addClip(jobId);
    const repository = new HighlightClipEditRepository(owner as never);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => repository.queue(edit(jobId, clipId))),
    );

    expect(results.filter((result) => result === null)).toHaveLength(1);
    expect(new Set(results.filter(Boolean))).toEqual(
      new Set([HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_RUNNING]),
    );
  });

  it('holds a user to three re-cuts at once and a clip to ten in all', async () => {
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    const clips = await Promise.all([1, 2, 3, 4].map((rank) => addClip(jobId, rank)));
    const repository = new HighlightClipEditRepository(owner as never);

    const results = await Promise.all(clips.map((clipId) => repository.queue(edit(jobId, clipId))));

    expect(results.filter((result) => result === null)).toHaveLength(3);

    await owner.orm.public.HighlightClipEdit.where((row) => row.id.isNotNull()).updateAndCount({
      status: 'READY',
      activeKey: null,
    });
    const first = clips[0]!;
    let last: HighlightErrorCode | null = null;
    for (let attempt = 0; attempt < 10 && last === null; attempt += 1) {
      last = await repository.queue(edit(jobId, first));
      await owner.orm.public.HighlightClipEdit.where((row) => row.id.isNotNull()).updateAndCount({
        status: 'FAILED',
        activeKey: null,
      });
    }
    expect(last).toBe(HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_LIMIT);
    await expect(
      owner.orm.public.HighlightClipEdit.where({ clipId: first })
        .aggregate((agg) => ({ total: agg.count() }))
        .then((counted) => counted.total),
    ).resolves.toBe(10);
  });

  it('lets the worker claim, renew and finish a re-cut, and nothing else', async () => {
    const jobId = await seedJob(owner, {
      status: 'COMPLETED',
      clipsExpireAt: new Date(Date.now() + 3_600_000),
    });
    const clipId = await addClip(jobId);
    await new HighlightClipEditRepository(owner as never).queue(edit(jobId, clipId));
    const queue = new HighlightClipEditQueueRepository(worker as never);
    const renditions = new HighlightRenderRepository(worker as never);

    const claimed = await queue.claimNext(new Date());

    expect(claimed).toMatchObject({ status: 'RENDERING', generation: 1, attempts: 1 });
    await expect(queue.claimNext(new Date())).resolves.toBeNull();
    await expect(queue.renew(claimed!, new Date())).resolves.toBe(true);
    await expect(queue.findTarget(claimed!, new Date())).resolves.toMatchObject({ id: clipId });
    await queue.transaction(async (tx) => {
      await expect(queue.markReady(tx, claimed!)).resolves.toBe(true);
      await expect(renditions.lockLiveClip(tx, jobId, clipId)).resolves.toBe(true);
      await renditions.createReadyRendition(tx, {
        id: claimed!.id,
        clipId,
        aspect: claimed!.aspect,
        renderVersion: claimed!.renderVersion,
        status: 'READY',
        videoAssetId: 'asset-new',
      });
    });
    await expect(owner.orm.public.HighlightClipEdit.all()).resolves.toEqual([
      expect.objectContaining({ status: 'READY', activeKey: null }),
    ]);
    for (const statement of [
      'UPDATE highlight_clip_edits SET start_ms = 0',
      'UPDATE highlight_clip_edits SET user_id = $$other$$',
      'DELETE FROM highlight_clip_edits',
      'SELECT 1 FROM highlight_job_refunds',
      'DELETE FROM highlight_job_refunds',
    ]) {
      await expect(runStatement(worker, statement)).rejects.toThrow(/permission denied/u);
    }
  });
});
