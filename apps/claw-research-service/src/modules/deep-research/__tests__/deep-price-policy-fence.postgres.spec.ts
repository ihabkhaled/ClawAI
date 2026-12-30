// A job of a price rule this image does not run, beside a job it does, on a REAL PostgreSQL: the newer row stays
// byte-equal and the older one is still claimed, handed over, settled and shown. Then the PREVIOUS release's own
// repository reads the same tables. Runs only when DEEP_PRICE_POLICY_PG_URL names a THROWAWAY database with the
// research migrations applied; the previous release also needs DEEP_PRICE_POLICY_PREVIOUS_SRC (its `src` folder).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type PrismaClient, type ResearchJob, ResearchJobStatus } from '../../../generated/prisma';
import { AccountDeletionRepository } from '../../account-deletion/repositories/account-deletion.repository';
import { DEEP_JOB_ADMITTING_STAGE } from '../constants/deep-admission.constants';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobGaugesRepository } from '../repositories/research-job-gauges.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { settlementOf } from '../utilities/deep-job-settlement.utility';
import {
  addJob,
  bytesOf,
  connect,
  emptyJobs,
  minutes,
  NEWER,
  NOW,
} from './deep-price-policy-pg-harness';

const URL = process.env['DEEP_PRICE_POLICY_PG_URL'];
const PREVIOUS = process.env['DEEP_PRICE_POLICY_PREVIOUS_SRC'];
const { QUEUED, RUNNING, WRITING, COMPLETED, COMPLETED_PARTIAL, CANCELLED, PAUSED_BUDGET } =
  ResearchJobStatus;

describe.skipIf(URL === undefined)('a job of a price rule this image does not run', () => {
  let prisma: PrismaClient;
  let repo: ResearchJobRepository;
  let evidence: ResearchJobEvidenceRepository;

  const newer = (over: Parameters<typeof addJob>[1] = {}): Promise<ResearchJob> =>
    addJob(prisma, { pricePolicyVersion: NEWER, ...over });
  const claim = (): Promise<ResearchJob | null> => repo.claimNext('lease', NOW, minutes(2), 5, 10);
  const settlement = () => {
    const allowance = { settle: vi.fn(async () => {}) };
    return { allowance, service: new DeepJobSettlementService(repo, allowance as never) };
  };
  const ownerService = () => {
    const finalizer = { finalize: vi.fn(async () => true) };
    const ends = { ended: vi.fn(async () => {}) };
    const service = new DeepResearchJobsService(
      repo,
      {} as never,
      { listSources: async () => [], forJob: async () => [], list: async () => [] } as never,
      { findById: async () => null } as never,
      finalizer as never,
      {} as never,
      ends as never,
    );
    // The page read is not under test here; the writes are.
    vi.spyOn(service, 'get').mockResolvedValue({} as never);
    return { service, finalizer, ends };
  };

  beforeAll(() => {
    prisma = connect(URL as string);
    repo = new ResearchJobRepository(prisma as never);
    evidence = new ResearchJobEvidenceRepository(prisma as never);
  });
  beforeEach(() => emptyJobs(prisma));
  afterAll(() => prisma.$disconnect());

  it.each([
    ['waiting', { status: QUEUED }],
    [
      'left by a worker that died',
      { status: RUNNING, leaseToken: 'dead', leaseUntil: minutes(-9) },
    ],
    ['asked to stop', { status: QUEUED, cancelRequested: true }],
  ])('is not claimed while %s, and the job behind it is', async (_state, over) => {
    const theirs = await newer({ ...over, createdAt: minutes(-90) });
    const ours = await addJob(prisma, { createdAt: minutes(-10) });
    const before = await bytesOf(prisma, theirs.id);

    expect((await claim())?.id).toBe(ours.id);
    await expect(claim()).resolves.toBeNull();

    await expect(bytesOf(prisma, theirs.id)).resolves.toEqual(before);
    await expect(repo.queuedOrder(10, NOW)).resolves.not.toContain(theirs.id);
    await expect(
      new ResearchJobGaugesRepository(prisma as never).oldestDueSince(minutes(5)),
    ).resolves.toEqual(ours.nextRunAt);
  });

  it('is claimed under version 1, which every image runs', async () => {
    const ours = await addJob(prisma, { pricePolicyVersion: 1 });
    expect((await claim())?.id).toBe(ours.id);
  });

  it('is not released as an abandoned start', async () => {
    const start = { stage: DEEP_JOB_ADMITTING_STAGE, createdAt: minutes(-90) };
    const theirs = await newer(start);
    const ours = await addJob(prisma, start);
    const before = await bytesOf(prisma, theirs.id);

    const taken = await repo.claimStalePending(NOW, 1);

    expect(taken.map((job) => job.id)).toEqual([ours.id]);
    await expect(bytesOf(prisma, theirs.id)).resolves.toEqual(before);
  });

  it('is not settled and holds nothing up: the job behind it settles, and the gauges tell them apart', async () => {
    const done = { status: COMPLETED, reportMarkdown: 'text', searchesAnswered: 1 };
    const theirs = await newer({ ...done, finishedAt: minutes(-90) });
    const ours = await addJob(prisma, { ...done, finishedAt: minutes(-10) });
    const before = await bytesOf(prisma, theirs.id);
    const gauges = new ResearchJobGaugesRepository(prisma as never);
    const { allowance, service } = settlement();
    await expect(gauges.oldestUnsettledSince()).resolves.toEqual(ours.finishedAt);

    await expect(service.settle(theirs.id)).resolves.toBe(false);
    await expect(service.retryOwed()).resolves.toBe(1);
    await expect(service.retryOwed()).resolves.toBe(0);

    expect(allowance.settle).toHaveBeenCalledTimes(1);
    expect(allowance.settle).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: ours.requestKey, settlement: 'CONSUME' }),
    );
    await expect(bytesOf(prisma, theirs.id)).resolves.toEqual(before);
    await expect(repo.oldestUnsettledSince()).resolves.toBeNull();
    await expect(gauges.unknownPriceRule()).resolves.toBe(1);
  });

  it('keeps waiting for its report: not sent, not ended past the window, no late report taken', async () => {
    const waiting = {
      status: WRITING,
      reportRequestedAt: new Date('2020-01-01'),
      researchPlan: {},
    };
    const theirs = await newer(waiting);
    const partial = await newer({ status: COMPLETED_PARTIAL, finishedAt: minutes(-5) });
    const ours = await addJob(prisma, { ...waiting, reportRequestedAt: new Date('2020-01-02') });
    const before = await Promise.all([theirs.id, partial.id].map((id) => bytesOf(prisma, id)));
    // The older wait must not fill a batch of one: the job this image can serve is in it.
    expect((await evidence.listWriting(1)).map((job) => job.id)).toEqual([ours.id]);
    const publish = vi.fn(async (_job: unknown) => true);
    const handover = new DeepJobHandoverManager(
      repo,
      evidence,
      { publish } as never,
      new DeepPlannerLimitsService(),
    );

    await handover.sweep();
    await expect(handover.publish(theirs.id)).resolves.toBe(false);
    await expect(handover.endWithoutReport(theirs.id)).resolves.toBe(false);
    for (const id of [theirs.id, partial.id]) {
      await expect(
        evidence.saveReport({
          id,
          markdown: 'late',
          provider: null,
          model: null,
          wordCount: 1,
          partial: false,
          now: NOW,
        }),
      ).resolves.toBe('WRONG_STATE');
    }

    // Ending at the window asks the writer one last time, for our job only.
    expect(publish.mock.calls).toEqual([[expect.objectContaining({ id: ours.id })]]);
    expect((await repo.findById(ours.id))?.status).toBe(COMPLETED_PARTIAL);
    await expect(
      Promise.all([theirs.id, partial.id].map((id) => bytesOf(prisma, id))),
    ).resolves.toEqual(before);
  });

  it.each([QUEUED, WRITING, PAUSED_BUDGET])(
    'only has its cancel written down while %s; nothing ends it here',
    async (status) => {
      const theirs = await newer({ status, reportRequestedAt: NOW });
      const { service, finalizer, ends } = ownerService();

      await service.cancel(theirs.userId, theirs.id);

      const row = await repo.findById(theirs.id);
      expect({ ...row, updatedAt: null }).toEqual({
        ...theirs,
        updatedAt: null,
        cancelRequested: true,
      });
      expect(finalizer.finalize).not.toHaveBeenCalled();
      expect(ends.ended).not.toHaveBeenCalled();
    },
  );

  it('still cancels a WRITING job this image runs', async () => {
    const ours = await addJob(prisma, { status: WRITING });
    const { service, ends } = ownerService();
    await service.cancel(ours.userId, ours.id);
    expect((await repo.findById(ours.id))?.status).toBe(CANCELLED);
    expect(ends.ended).toHaveBeenCalledWith(ours.id);
  });

  it("is hidden and emptied by the owner's delete, and what it owes is unchanged", async () => {
    const theirs = await newer({
      status: COMPLETED,
      reportMarkdown: 'a private report',
      searchesAnswered: 1,
      finishedAt: NOW,
    });
    await expect(repo.softDelete(theirs.id, theirs.userId, NOW)).resolves.toBe(true);

    const row = (await repo.findById(theirs.id)) as ResearchJob;
    expect(row).toMatchObject({ deletedAt: NOW, settledAt: null, topic: '', questions: [] });
    expect(settlementOf(row)).toBe(settlementOf(theirs));
    expect(JSON.stringify(await bytesOf(prisma, theirs.id))).not.toContain('private');
    await expect(repo.listOwned(theirs.userId, 10)).resolves.toEqual([]);
  });

  it('is shown in the list, and retention empties it only once it is settled', async () => {
    const theirs = await newer({ status: COMPLETED, finishedAt: minutes(-90) });
    expect((await repo.listOwned(theirs.userId, 10)).map((job) => job.id)).toEqual([theirs.id]);
    await expect(repo.emptyExpired(NOW, NOW, 10)).resolves.toBe(0);
    await repo.markSettled(theirs.id, NOW);
    await expect(repo.emptyExpired(NOW, NOW, 10)).resolves.toBe(1);
    await expect(repo.listOwned(theirs.userId, 10)).resolves.toEqual([]);
  });

  it('survives the deletion of its account without a word of the person, and goes once settled', async () => {
    const userId = 'pg-gone';
    const running = await newer({
      userId,
      status: RUNNING,
      leaseToken: 'w',
      leaseUntil: minutes(2),
    });
    const ended = await newer({
      userId,
      status: COMPLETED,
      reportMarkdown: 'a private report',
      searchesAnswered: 1,
      title: 'a private title',
      threadId: 'private-thread',
      finishedAt: NOW,
    });
    await addJob(prisma, { userId });
    await newer({ userId, status: COMPLETED, finishedAt: NOW, settledAt: NOW });
    const bystander = await newer();
    const before = await bytesOf(prisma, bystander.id);
    const accounts = new AccountDeletionRepository(prisma as never);

    const first = await accounts.deleteAllForUser(userId);
    await accounts.deleteAllForUser(userId);

    expect(first).toMatchObject({ jobs: 2, jobsKeptForSettlement: 2 });
    await expect(prisma.researchJob.count({ where: { userId } })).resolves.toBe(2);
    const rows = JSON.stringify(
      await Promise.all([running.id, ended.id].map((id) => bytesOf(prisma, id))),
    );
    expect(rows).not.toContain('private');
    expect(await repo.findById(running.id)).toMatchObject({
      status: RUNNING,
      leaseToken: 'w',
      cancelRequested: true,
      deletedAt: null,
    });
    const kept = (await repo.findById(ended.id)) as ResearchJob;
    expect(kept.deletedAt).not.toBeNull();
    expect(settlementOf(kept)).toBe(settlementOf(ended));
    await expect(bytesOf(prisma, bystander.id)).resolves.toEqual(before);

    await prisma.researchJob.updateMany({ where: { userId }, data: { settledAt: NOW } });
    await accounts.deleteAllForUser(userId);
    await expect(prisma.researchJob.count({ where: { userId } })).resolves.toBe(0);
  });

  it.skipIf(PREVIOUS === undefined)(
    'does not stop the previous release from claiming, settling, sweeping and listing its own jobs',
    async () => {
      const old = (await import(/* @vite-ignore */ `${PREVIOUS}/generated/prisma/index.js`)) as {
        PrismaClient: new (options: unknown) => PrismaClient;
      };
      const { ResearchJobRepository: OldRepository } = (await import(
        /* @vite-ignore */ `${PREVIOUS}/modules/deep-research/repositories/research-job.repository`
      )) as { ResearchJobRepository: typeof ResearchJobRepository };
      const { PrismaPg } = await import('@prisma/adapter-pg');
      const client = new old.PrismaClient({
        adapter: new PrismaPg({ connectionString: URL as string }),
      });
      const previous = new OldRepository(client as never);
      const userId = 'pg-both';
      const done = { userId, status: COMPLETED, finishedAt: minutes(-5) };
      const start = {
        userId,
        stage: DEEP_JOB_ADMITTING_STAGE,
        createdAt: minutes(-90),
        nextRunAt: minutes(60),
      };
      const nextRunAt = minutes(60);
      await newer({ userId, nextRunAt });
      await newer(done);
      await newer(start);
      const ours = await addJob(prisma, { userId });
      const owed = await addJob(prisma, done);
      const abandoned = await addJob(prisma, start);
      try {
        expect((await previous.claimNext('old', NOW, minutes(2), 5, 10))?.id).toBe(ours.id);
        expect((await previous.unsettled(10)).map((job) => job.id)).toContain(owed.id);
        expect((await previous.claimStalePending(NOW, 10)).map((job) => job.id)).toContain(
          abandoned.id,
        );
        await expect(previous.listOwned(userId, 10)).resolves.toHaveLength(4);
      } finally {
        await client.$disconnect();
      }
    },
  );
});
