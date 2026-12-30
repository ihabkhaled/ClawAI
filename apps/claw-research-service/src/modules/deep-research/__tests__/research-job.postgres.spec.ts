// The repository's SQL against a REAL PostgreSQL: the unique request key, the conditional activation, the sweep's
// claim against a retry's touch, and the wipe of a finished job. Runs only when DEEP_ADMISSION_PG_URL names a
// THROWAWAY database with the research migrations applied (never dev or prod data); everything else in this
// module is tested in memory.
import { randomUUID } from 'node:crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import {
  DeepResearchBillingKind,
  DeepResearchJobOrigin,
  DeepResearchJobSize,
} from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaClient, ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_JOB_ADMITTING_STAGE,
  DEEP_JOB_RELEASING_STAGE,
} from '../constants/deep-admission.constants';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { initialPlanState } from '../utilities/deep-job-query-planner.utility';
import type { DeepJobActivation, DeepJobOpenInput } from '../types/deep-research.types';

const URL = process.env['DEEP_ADMISSION_PG_URL'];
const NOW = new Date('2026-12-20T12:00:00.000Z');
const LATER = new Date('2026-12-20T13:00:00.000Z');
const CAPS = { maxQueries: 10, maxPages: 10, maxMinutes: 10, maxCostMicroUsd: null };

describe.skipIf(URL === undefined)('Deep research job repository on a real PostgreSQL', () => {
  let prisma: PrismaClient;
  let repo: ResearchJobRepository;

  const input = (userId: string, requestKey: string): DeepJobOpenInput => ({
    userId,
    origin: DeepResearchJobOrigin.PAGE,
    requestKey,
    topic: 'a private topic',
    questions: ['a private question'],
    threadId: null,
    focus: null,
    language: null,
    reportProvider: null,
    reportModel: null,
    chatUserMessageId: null,
    chatAssistantMessageId: null,
    planSlug: 'pro',
    startedByAdmin: false,
    caps: CAPS,
    reserveMicroUsd: 0,
    planState: initialPlanState({
      topic: 'a private topic',
      questions: ['a private question'],
    } as never),
    now: NOW,
    expiresAt: new Date('2027-01-20T12:00:00.000Z'),
  });

  const window = (userId: string): { userId: string; dayStart: Date; monthStart: Date } => ({
    userId,
    dayStart: new Date('2026-12-20T00:00:00.000Z'),
    monthStart: new Date('2026-12-01T00:00:00.000Z'),
  });

  const open = (userId: string, requestKey: string) =>
    repo.openPending(window(userId), requestKey, () => ({
      refusal: null,
      input: input(userId, requestKey),
    }));

  const activation = (jobId: string): DeepJobActivation => ({
    jobId,
    billing: DeepResearchBillingKind.INCLUDED,
    size: DeepResearchJobSize.STANDARD,
    priceMicroUsd: 0,
    caps: CAPS,
    reserveMicroUsd: 0,
    planSlug: 'pro',
    now: NOW,
    expiresAt: new Date('2027-01-20T12:00:00.000Z'),
  });

  const newKey = (): string => `page:pg:${randomUUID()}`;
  const newUser = (): string => `pg-user-${randomUUID()}`;

  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: URL as string }) });
    repo = new ResearchJobRepository(prisma as never);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('creates one pending row for one key, also when eight starts race', async () => {
    const userId = newUser();
    const key = newKey();

    const results = await Promise.all(Array.from({ length: 8 }, () => open(userId, key)));

    expect(results.filter((r) => r.refusal === null && !r.existing)).toHaveLength(1);
    expect(results.filter((r) => r.refusal === null && r.existing)).toHaveLength(7);
    expect(await prisma.researchJob.count({ where: { requestKey: key } })).toBe(1);
    expect(await prisma.researchRun.count({ where: { userId } })).toBe(1);
    const row = await prisma.researchJob.findUniqueOrThrow({ where: { requestKey: key } });
    expect(row.stage).toBe(DEEP_JOB_ADMITTING_STAGE);
    expect(row.nextRunAt.getFullYear()).toBe(2999);
  });

  it('lets exactly one of two activations win and leaves a job the worker can claim', async () => {
    const userId = newUser();
    const key = newKey();
    const { job } = await open(userId, key);
    const jobId = (job as { id: string }).id;

    const won = await Promise.all([
      repo.activate(activation(jobId)),
      repo.activate(activation(jobId)),
    ]);

    expect(won.filter(Boolean)).toHaveLength(1);
    const row = await prisma.researchJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(row.stage).toBeNull();
    expect(row.status).toBe(ResearchJobStatus.QUEUED);
    expect(row.nextRunAt.getFullYear()).toBe(2026);
    expect(await repo.findByRequestKey(key)).not.toBeNull();
  });

  it('counts a pending start toward the day and removes it without a trace when discarded', async () => {
    const userId = newUser();
    const { job } = await open(userId, newKey());
    const jobId = (job as { id: string }).id;

    const during = await repo.usage(window(userId));
    expect(during.userStartsToday).toBe(1);
    expect(await repo.discardPending(jobId)).toBe(true);
    expect(await repo.discardPending(jobId)).toBe(false);

    expect((await repo.usage(window(userId))).userStartsToday).toBe(0);
    expect(await prisma.researchRun.count({ where: { userId } })).toBe(0);
  });

  it('never activates a row after the sweep claimed it', async () => {
    const userId = newUser();
    const stale = (await open(userId, newKey())).job as { id: string };

    const claimed = await repo.claimStalePending(LATER, 100);

    expect(claimed.filter((row) => row.userId === userId).map((row) => row.id)).toContain(stale.id);
    expect((await prisma.researchJob.findUniqueOrThrow({ where: { id: stale.id } })).stage).toBe(
      DEEP_JOB_RELEASING_STAGE,
    );
    expect(await repo.activate(activation(stale.id))).toBe(false);
  });

  it('settles the race between an activation and a sweep claim: exactly one wins', async () => {
    const userId = newUser();
    const ids: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      ids.push(((await open(userId, newKey())).job as { id: string }).id);
    }

    const outcomes = await Promise.all([
      ...ids.map((id) => repo.activate(activation(id))),
      repo.claimStalePending(LATER, 100),
    ]);

    const activated = ids.filter((_, index) => outcomes[index] === true);
    const claimedIds = (outcomes[ids.length] as { id: string; userId: string }[])
      .filter((row) => row.userId === userId)
      .map((row) => row.id);
    for (const id of ids) {
      expect(activated.includes(id) !== claimedIds.includes(id)).toBe(true);
    }
  });

  it('claims a row left RELEASING again on the next round', async () => {
    const userId = newUser();
    const id = ((await open(userId, newKey())).job as { id: string }).id;
    await repo.claimStalePending(LATER, 100);

    const again = await repo.claimStalePending(LATER, 100);

    expect(again.map((row) => row.id)).toContain(id);
  });

  it('wipes a finished job, keeps its counters, and refuses an active one or another user', async () => {
    const userId = newUser();
    const id = ((await open(userId, newKey())).job as { id: string }).id;
    await repo.activate(activation(id));
    expect(await repo.softDelete(id, userId, LATER)).toBe(false);

    await prisma.researchJob.update({
      where: { id },
      data: {
        status: ResearchJobStatus.COMPLETED,
        queriesUsed: 7,
        sourcesFound: 3,
        settledAt: NOW,
      },
    });
    expect(await repo.softDelete(id, newUser(), LATER)).toBe(false);
    expect(await repo.softDelete(id, userId, LATER)).toBe(true);
    expect(await repo.softDelete(id, userId, LATER)).toBe(false);

    const row = await prisma.researchJob.findUniqueOrThrow({ where: { id } });
    expect(row.topic).toBe('');
    expect(row.deletedAt).not.toBeNull();
    expect(row.queriesUsed).toBe(7);
    expect(row.sourcesFound).toBe(3);
    expect(await repo.findOwned(id, userId)).toBeNull();
  });

  it('lists a finished unsettled job for the settlement loop and settles it once', async () => {
    const userId = newUser();
    const id = ((await open(userId, newKey())).job as { id: string }).id;
    await repo.activate(activation(id));
    await prisma.researchJob.update({
      where: { id },
      data: { status: ResearchJobStatus.FAILED, finishedAt: NOW },
    });

    expect((await repo.unsettled(1000)).map((row) => row.id)).toContain(id);
    const both = await Promise.all([repo.markSettled(id, NOW), repo.markSettled(id, NOW)]);

    expect(both.filter(Boolean)).toHaveLength(1);
    expect((await repo.unsettled(1000)).map((row) => row.id)).not.toContain(id);
  });

  it('keeps a job the planner moved on visible and owned, whatever its stage says', async () => {
    const userId = newUser();
    const id = ((await open(userId, newKey())).job as { id: string }).id;
    await repo.activate(activation(id));

    await prisma.researchJob.update({ where: { id }, data: { stage: 'SEARCHING' } });

    expect((await repo.findOwned(id, userId))?.id).toBe(id);
    expect((await repo.usage(window(userId))).userStartsToday).toBe(1);
  });

  it('moves a job whose settlement failed behind the ones not tried, and reports the oldest owed', async () => {
    const userId = newUser();
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const id = ((await open(userId, newKey())).job as { id: string }).id;
      await repo.activate(activation(id));
      await prisma.researchJob.update({
        where: { id },
        data: { status: ResearchJobStatus.FAILED, finishedAt: new Date(NOW.getTime() + index) },
      });
      ids.push(id);
    }
    const mine = async (): Promise<string[]> =>
      (await repo.unsettled(10_000)).filter((row) => row.userId === userId).map((row) => row.id);
    expect(await mine()).toEqual(ids);

    await repo.noteSettleTry(ids[0] as string, LATER);

    expect(await mine()).toEqual([ids[1], ids[2], ids[0]]);
    expect((await repo.oldestUnsettledSince())?.getTime()).toBeLessThanOrEqual(NOW.getTime());
    await repo.markSettled(ids[0] as string, NOW);
    await repo.noteSettleTry(ids[0] as string, new Date(LATER.getTime() + 3_600_000));
    const after = await prisma.researchJob.findUniqueOrThrow({ where: { id: ids[0] as string } });
    expect(after.leaseUntil?.getTime()).toBe(LATER.getTime());
  });

  it('empties a settled job finished before the cutoff, and nothing else (made-up rows)', async () => {
    const cutoff = new Date('2026-09-01T00:00:00.000Z');
    const before = new Date(cutoff.getTime() - 1);
    async function finished(finishedAt: Date, settledAt: Date | null) {
      const id = ((await open(newUser(), newKey())).job as { id: string }).id;
      await repo.activate(activation(id));
      return prisma.researchJob.update({
        where: { id },
        data: { status: ResearchJobStatus.COMPLETED, finishedAt, settledAt },
      });
    }
    const old = await finished(before, NOW);
    const owed = await finished(before, null);
    const edge = await finished(cutoff, NOW);

    while ((await repo.emptyExpired(cutoff, NOW, 200)) > 0);

    const rows = await prisma.researchJob.findMany({
      where: { id: { in: [old.id, owed.id, edge.id] } },
    });
    expect(rows).toHaveLength(3);
    expect(rows.filter((job) => job.deletedAt !== null).map((job) => job.id)).toEqual([old.id]);
    // The sweep empties the job only: the run that holds the evidence is not part of it.
    await expect(prisma.researchRun.count({ where: { id: old.runId } })).resolves.toBe(1);
  });

  describe('the order jobs are claimed in (made-up rows)', () => {
    const WAIT_MINUTES = 30;
    const minutesBefore = (minutes: number): Date => new Date(LATER.getTime() - minutes * 60_000);

    async function queueJob(planSlug: string | null, createdAt: Date): Promise<string> {
      const id = ((await open(newUser(), newKey())).job as { id: string }).id;
      await repo.activate({ ...activation(id), planSlug });
      await prisma.researchJob.update({ where: { id }, data: { createdAt } });
      return id;
    }

    beforeAll(async () => {
      // A throwaway database: nothing else may be waiting, or it would join the order under test.
      await prisma.researchJob.updateMany({
        where: { status: { in: [ResearchJobStatus.QUEUED, ResearchJobStatus.RUNNING] } },
        data: { status: ResearchJobStatus.CANCELLED },
      });
    });

    it('claims paid first, never starves an old Free job, and shows the same order as the place in line', async () => {
      const freeFresh = await queueJob('free', minutesBefore(10));
      const paidNew = await queueJob('pro', minutesBefore(1));
      const freeStarved = await queueJob('free', minutesBefore(45));
      const paidMid = await queueJob('plus', minutesBefore(5));
      const freeOld = await queueJob('free', minutesBefore(20));
      const expected = [freeStarved, paidMid, paidNew, freeOld, freeFresh];

      expect(await repo.queuedOrder(WAIT_MINUTES, LATER)).toEqual(expected);

      const claimed: string[] = [];
      for (let turn = 0; turn < expected.length; turn += 1) {
        const job = await repo.claimNext(
          randomUUID(),
          LATER,
          new Date(LATER.getTime() + 60_000),
          100,
          WAIT_MINUTES,
        );
        claimed.push(job?.id ?? 'none');
      }
      expect(claimed).toEqual(expected);
    });

    it('lets two workers claim at the same moment without ever taking the same job', async () => {
      const first = await queueJob('pro', minutesBefore(3));
      const second = await queueJob('free', minutesBefore(2));
      const claimAt = () =>
        repo.claimNext(randomUUID(), LATER, new Date(LATER.getTime() + 60_000), 100, WAIT_MINUTES);

      const taken = (await Promise.all([claimAt(), claimAt(), claimAt()])).map(
        (job) => job?.id ?? null,
      );

      expect(taken.filter((id) => id !== null).sort()).toEqual([first, second].sort());
      expect(taken.filter((id) => id === null)).toHaveLength(1);
    });

    it('lets a job with no plan fact wait like a Free one, in the database too', async () => {
      const noPlan = await queueJob(null, minutesBefore(10));
      const paid = await queueJob('pro', minutesBefore(1));

      expect(await repo.queuedOrder(WAIT_MINUTES, LATER)).toEqual([paid, noPlan]);
      const claimAt = () =>
        repo.claimNext(randomUUID(), LATER, new Date(LATER.getTime() + 60_000), 100, WAIT_MINUTES);
      expect((await claimAt())?.id).toBe(paid);
      expect((await claimAt())?.id).toBe(noPlan);
    });
  });
});
