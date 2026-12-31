// The pause of a job at its accepted limit on a REAL PostgreSQL: an approval, a finish, a cancel and the deadline at
// the same moment, in many random orders. Runs only when DEEP_PAUSE_PG_URL names a THROWAWAY database with the
// research migrations applied (never dev or prod data: it empties the job tables).
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { all } from '@prisma/orm-postgres/orm-client';

import {
  type ResearchJob,
  type ResearchJobCreateInput,
  ResearchJobStatus,
  type ResearchJobUpdateInput,
} from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { DeepJobHandoverManager } from '../managers/deep-job-handover.manager';
import { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobPauseRepository } from '../repositories/research-job-pause.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { ResearchJobSourceRepository } from '../repositories/research-job-source.repository';
import { DeepJobDecisionsService } from '../services/deep-job-decisions.service';
import { DeepJobReportWritebackService } from '../services/deep-job-report-writeback.service';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { DeepResearchJobsService } from '../services/deep-research-jobs.service';
import { emptyPlanState } from '../utilities/deep-job-plan-state.utility';
import { addJob, connect, emptyJobs, jobById, NEWER } from './deep-price-policy-pg-harness';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

const URL = process.env['DEEP_PAUSE_PG_URL'];
const ORDERS = 50;
const { PAUSED_BUDGET, EXTENDING, QUEUED, RUNNING, WRITING, CANCELLED } = ResearchJobStatus;
const ENDED: ResearchJobStatus[] = ['CANCELLED', 'FAILED', 'COMPLETED', 'COMPLETED_PARTIAL'];

const HOUR = 3_600_000;
const later = (ms: number): Date => new Date(Date.now() + ms);
const wait = (ms: number): Promise<void> => new Promise((resolve) => void setTimeout(resolve, ms));

/** Runs every action after its own short random wait, all at once. */
const together = (actions: Array<() => Promise<unknown>>): Promise<unknown[]> =>
  Promise.all(
    actions.map(async (action) => {
      await wait(Math.random() * 12);
      return action();
    }),
  );

describe.skipIf(URL === undefined)('a paused job on a real PostgreSQL', () => {
  let prisma: PrismaDatabase;
  const settle = vi.fn(async (_input: { requestId: string; settlement: string }) => {});
  const extend = vi.fn();

  const rig = (platformMonthlyBudgetMicroUsd: number | null = null) => {
    const client = prisma as never;
    const jobs = new ResearchJobRepository(client);
    const evidence = new ResearchJobEvidenceRepository(client);
    const pauseRows = new ResearchJobPauseRepository(client);
    const allowance = { settle, extend } as never;
    const events = { audit: vi.fn(), finished: vi.fn() };
    const settlement = new DeepJobSettlementService(jobs, allowance, events as never);
    const ends = new DeepJobEndManager(jobs, settlement, events as never);
    const limits = new DeepPlannerLimitsService();
    const handover = new DeepJobHandoverManager(
      jobs,
      evidence,
      { publish: async () => true } as never,
      limits,
      ends,
    );
    const finalizer = new DeepJobFinalizeManager(
      jobs,
      new ResearchJobSourceRepository(client),
      { persistInBackground: vi.fn() } as never,
      handover,
      { notifyInBackground: vi.fn() } as never,
      ends,
    );
    const pauses = new DeepJobPauseManager(
      jobs,
      pauseRows,
      finalizer,
      allowance,
      {
        current: async () => ({
          settings: { searchIntervalMs: 0, platformMonthlyBudgetMicroUsd },
        }),
      } as never,
      events as never,
    );
    const views = new DeepResearchJobsService(
      jobs,
      {} as never,
      { forDetail: async () => [] } as never,
      { findById: async () => null } as never,
      finalizer,
      {} as never,
      ends,
      undefined,
      undefined,
      undefined,
      undefined,
      pauses,
    );
    const decisions = new DeepJobDecisionsService(jobs, views, pauses, finalizer);
    const writeback = new DeepJobReportWritebackService(jobs, evidence, handover, limits, ends);
    return { jobs, pauseRows, pauses, finalizer, views, decisions, writeback, events };
  };

  const limitJob = (over: Partial<ResearchJobCreateInput> = {}): Promise<ResearchJob> =>
    addJob(prisma, {
      pricePolicyVersion: NEWER,
      priceMicroUsd: 1_000n,
      maxCostMicroUsd: 500n,
      reservedMicroUsd: 500n,
      costMicroUsd: 500n,
      queriesUsed: 5,
      searchesAnswered: 5,
      budgetChoice: 'ASK',
      planState: { ...emptyPlanState(), searchUnits: { answered: 5, failed: 0 } } as never,
      expiresAt: later(HOUR),
      ...over,
    });

  const pausedJob = (deadlineInMs: number): Promise<ResearchJob> =>
    limitJob({
      status: PAUSED_BUDGET,
      pauseId: randomUUID(),
      pauseRevision: 1,
      pauseReason: 'BUDGET_REACHED',
      pausedAt: later(-HOUR),
      decisionDeadlineAt: later(deadlineInMs),
    });

  const read = (id: string): Promise<ResearchJob> => jobById(prisma, id);
  const settledTimes = (job: ResearchJob): number =>
    settle.mock.calls.filter(([input]) => input.requestId === job.requestKey).length;

  const empty = async (): Promise<void> => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await emptyJobs(prisma);
  };

  beforeAll(() => {
    prisma = connect(URL as string);
  });
  beforeEach(async () => {
    settle.mockClear();
    extend.mockReset();
    extend.mockImplementation(async (ask: { expectedTotalMicroUsd: number }) => {
      await wait(Math.random() * 5);
      return {
        applied: true,
        totalBudgetMicroUsd: ask.expectedTotalMicroUsd,
        maxCostMicroUsd: ask.expectedTotalMicroUsd / 2,
      };
    });
    await empty();
  });
  afterAll(() => prisma.close());

  it('approve, finish, cancel and the deadline together: one decision, one settlement (DR-210)', async () => {
    const seen = new Set<string>();
    for (let order = 0; order < ORDERS; order += 1) {
      const { pauses } = rig();
      // The deadline falls inside the same few milliseconds.
      const job = await pausedJob(Math.random() * 14 - 2);
      const [approved, finished, cancelled] = (await together([
        async () => (await pauses.approve(job, 400)).accepted,
        () => pauses.finish(job, DeepJobStopReason.FINISHED_BY_USER),
        () => pauses.cancel(job),
        () => pauses.sweep(),
      ])) as boolean[];
      const after = await read(job.id);
      const overdue = after.finishReason === DeepJobStopReason.COST_CAP;
      const winners = [approved, finished, cancelled, overdue].filter(Boolean);
      expect(winners, `order ${String(order)} ended ${after.status}`).toHaveLength(1);

      if (approved) {
        expect(after).toMatchObject({ status: QUEUED, priceMicroUsd: 1_400n, settledAt: null });
        expect(new Set(extend.mock.calls.map(([ask]) => ask.approvalKey)).size).toBe(1);
      } else {
        expect(extend).not.toHaveBeenCalled();
        expect(after.priceMicroUsd).toBe(1_000n);
        expect(after.status).toBe(cancelled ? CANCELLED : WRITING);
      }
      expect(settledTimes(job)).toBe(cancelled ? 1 : 0);
      seen.add(
        ['approve', 'finish', 'cancel', 'deadline'][
          [approved, finished, cancelled, overdue].indexOf(true)
        ] ?? '',
      );
      extend.mockClear();
      await empty();
    }
    // The orders really differed: a run where one side always wins proves little.
    expect(seen.size).toBeGreaterThan(1);
  }, 240_000);

  it('a cancel against a finish, the deadline and an unanswered top-up: one cause, one settlement (M4-6)', async () => {
    for (let order = 0; order < ORDERS; order += 1) {
      const { pauses, views, decisions } = rig();
      const job = await pausedJob(Math.random() * 14 - 2);
      extend.mockRejectedValue(new DeepAllowanceUnavailableError('no answer'));
      const answer = { pauseId: job.pauseId as string, revision: job.pauseRevision };
      await together([
        () => views.cancel(job.userId, job.id),
        () => views.cancel(job.userId, job.id),
        () => decisions.finish(job.userId, job.id, answer).catch(() => null),
        () =>
          decisions
            .topUp(job.userId, job.id, {
              ...answer,
              addMicroUsd: 400,
              expectedTotalMicroUsd: 1_400,
            })
            .catch(() => null),
        () => pauses.sweep(),
      ]);
      // A cancel written down while the pause changed hands is carried out by the next round.
      await pauses.sweep();

      const after = await read(job.id);
      expect([CANCELLED, WRITING], `order ${String(order)}`).toContain(after.status);
      expect(settledTimes(job)).toBe(after.status === CANCELLED ? 1 : 0);
      expect(after.priceMicroUsd).toBe(1_000n);
      await empty();
    }
  }, 240_000);

  it('a cancel against our own failure and a finish of a running job: one cause, one settlement', async () => {
    for (let order = 0; order < ORDERS; order += 1) {
      const { finalizer, views, decisions } = rig();
      const leaseToken = randomUUID();
      const job = await limitJob({ status: RUNNING, leaseToken, leaseUntil: later(HOUR) });
      await together([
        () => views.cancel(job.userId, job.id),
        () => decisions.finish(job.userId, job.id, {}).catch(() => null),
        () => finalizer.finalize(job, leaseToken, DeepJobStopReason.INTERNAL_ERROR),
        () => finalizer.finalize(job, leaseToken, DeepJobStopReason.CANCELLED_BY_USER),
      ]);
      const after = await read(job.id);
      expect([WRITING, ...ENDED]).toContain(after.status);
      expect(settledTimes(job)).toBe(ENDED.includes(after.status) ? 1 : 0);
      await empty();
    }
  }, 240_000);

  it('a cancel against the report that is ready: one cause, one settlement', async () => {
    const seen = new Set<string>();
    for (let order = 0; order < ORDERS; order += 1) {
      const { views, writeback } = rig();
      const job = await limitJob({ status: WRITING, reportRequestedAt: later(-1_000) });
      const report = { userId: job.userId, outcome: 'WRITTEN', markdown: 'a report' } as never;
      await together([
        () => views.cancel(job.userId, job.id),
        () => writeback.apply(job.id, report).catch(() => null),
      ]);
      const after = await read(job.id);
      seen.add(after.status);
      expect(ENDED).toContain(after.status);
      expect(settledTimes(job)).toBe(1);
      await empty();
    }
    expect(seen.size).toBeGreaterThan(1);
  }, 240_000);

  it('starts no paid call once a cancel or a finish is asked for', async () => {
    const charges = new ResearchJobChargeRepository(prisma as never);
    for (const [over, wanted] of [
      [{}, DeepJobHoldResult.HELD],
      [{ cancelRequested: true }, DeepJobHoldResult.NO_ROOM],
      [{ finishReason: 'FINISHED_BY_USER' }, DeepJobHoldResult.NO_ROOM],
    ] as const) {
      const leaseToken = randomUUID();
      const job = await limitJob({
        status: RUNNING,
        leaseToken,
        leaseUntil: later(HOUR),
        costMicroUsd: 0n,
        ...over,
      });
      const hold = {
        jobId: job.id,
        leaseToken,
        operationId: 'op',
        lineKey: 'BASE',
        maxMicroUsd: 10,
      };
      await expect(charges.hold(hold)).resolves.toBe(wanted);
    }
  });

  it('pauses only a job its worker still holds, that nobody cancelled or finished', async () => {
    const { pauseRows } = rig();
    const stop = async (over: Partial<ResearchJobCreateInput>, token = 'mine') => {
      const job = await limitJob({
        status: RUNNING,
        leaseToken: 'mine',
        leaseUntil: later(HOUR),
        ...over,
      });
      const stopped = await pauseRows.stopAtLimit(
        {
          jobId: job.id,
          leaseToken: token,
          pauseId: randomUUID(),
          decisionHours: 24,
          topUp: null,
        },
        { limitMicroUsd: null, monthStart: later(-HOUR) },
      );
      return { stopped, row: await read(job.id) };
    };
    const { stopped, row } = await stop({});
    expect(stopped).toBe(true);
    expect(row).toMatchObject({ status: PAUSED_BUDGET, leaseToken: null, pauseRevision: 1 });
    expect(Number(row.decisionDeadlineAt) - Number(row.pausedAt)).toBe(24 * HOUR);
    // The database clock is stored as UTC, like every other time on the row.
    expect(Math.abs(Number(row.pausedAt) - Date.now())).toBeLessThan(5 * 60_000);
    await expect(stop({}, 'another')).resolves.toMatchObject({ stopped: false });
    await expect(stop({ cancelRequested: true })).resolves.toMatchObject({ stopped: false });
    await expect(stop({ finishReason: 'FINISHED_BY_USER' })).resolves.toMatchObject({
      stopped: false,
    });
  });

  it('gives the pause back to the lifetime and keeps the place in the line', async () => {
    const { pauses, jobs } = rig();
    const job = await pausedJob(HOUR);
    await pauses.approve(job, 400);
    const after = await read(job.id);
    expect(after).toMatchObject({
      status: QUEUED,
      createdAt: job.createdAt,
      maxCostMicroUsd: 700n,
      reservedMicroUsd: 700n,
      pausedAt: null,
      decisionDeadlineAt: null,
    });
    const moved = Number(after.expiresAt) - Number(job.expiresAt);
    expect(Math.abs(moved - HOUR)).toBeLessThan(60_000);
    // Never a restart: nothing crashed.
    const claimed = await jobs.claimNext('t', later(1_000), later(HOUR), 5);
    expect(claimed).toMatchObject({ id: job.id, resumeCount: 0 });
  });

  it('is left alone by every other sweep, and counts against its owner but takes no worker slot', async () => {
    const { jobs, pauses } = rig();
    extend.mockRejectedValue(new DeepAllowanceUnavailableError('no answer'));
    const waiting = await pausedJob(HOUR);
    const asking = await limitJob({
      userId: waiting.userId,
      status: EXTENDING,
      pauseId: randomUUID(),
      pauseReason: 'BUDGET_REACHED',
      pausedAt: later(-HOUR),
      decisionDeadlineAt: later(HOUR),
      topUpKey: 'k',
      topUpMicroUsd: 400n,
      expiresAt: later(-1_000),
    });
    await expect(jobs.claimNext('t', new Date(), later(HOUR), 5)).resolves.toBeNull();
    await expect(jobs.claimById(waiting.id, 't', new Date(), later(HOUR))).resolves.toBeNull();
    await expect(jobs.unsettled(50)).resolves.toEqual([]);
    await expect(jobs.claimStalePending(later(HOUR), 50)).resolves.toEqual([]);
    await expect(jobs.emptyExpired(later(HOUR), new Date(), 50)).resolves.toBe(0);
    await pauses.sweep();
    expect(await read(waiting.id)).toEqual(waiting);
    expect((await read(asking.id)).status).toBe(EXTENDING);
    await expect(jobs.runningCount()).resolves.toBe(0);
    const window = { userId: waiting.userId, dayStart: later(-HOUR), monthStart: later(-HOUR) };
    await expect(jobs.usage(window)).resolves.toMatchObject({
      userActive: 2,
      // The top-up being asked for counts as well: 400 of price is 200 of cost.
      platformCommittedMicroUsd: 1_200,
    });
  });

  const extendingJob = (deadlineInMs: number): Promise<ResearchJob> =>
    limitJob({
      status: EXTENDING,
      pauseId: randomUUID(),
      pauseRevision: 1,
      pauseReason: 'BUDGET_REACHED',
      pausedAt: later(-HOUR),
      decisionDeadlineAt: later(deadlineInMs),
      topUpKey: 'k',
      topUpMicroUsd: 400n,
    });

  it('ends a job whose top-up got no answer until the deadline, and only then', async () => {
    const { pauses } = rig();
    extend.mockRejectedValue(new DeepAllowanceUnavailableError('no answer'));
    const early = await extendingJob(HOUR);
    await pauses.sweep();
    expect((await read(early.id)).status).toBe(EXTENDING);
    await empty();

    const [first, second] = [await extendingJob(-2_000), await extendingJob(-1_000)];
    // Each is asked once more before it is ended: one a round while auth-service is silent.
    await pauses.sweep();
    await pauses.sweep();
    for (const job of [first, second]) {
      // Ended like every pause nobody answered: the report is written from what was found, then it is settled.
      expect(await read(job.id)).toMatchObject({
        status: WRITING,
        finishReason: 'COST_CAP',
        priceMicroUsd: 1_000n,
      });
      expect(settledTimes(job)).toBe(0);
    }
    expect(extend).toHaveBeenCalledTimes(3);
  });

  it('takes the answer that comes at last, even past the deadline', async () => {
    const { pauses } = rig();
    const job = await extendingJob(-1_000);
    await pauses.sweep();
    expect(await read(job.id)).toMatchObject({ status: QUEUED, priceMicroUsd: 1_400n });
  });

  it('raises the money kept for the report by the same share as the limit', async () => {
    const { pauseRows } = rig();
    const raised = async (
      over: Partial<ResearchJobUpdateInput>,
      optionCaps: Array<{ key: never; maxCostMicroUsd: number }> | null = null,
    ): Promise<bigint> => {
      const job = await extendingJob(HOUR);
      await prisma.orm.public.ResearchJob.where({ id: job.id }).updateFirst(over);
      await pauseRows.resume(
        { jobId: job.id, pauseId: job.pauseId as string, revision: job.pauseRevision },
        { totalMicroUsd: 2_000, maxCostMicroUsd: 1_000, optionCaps },
      );
      return (await read(job.id)).finalizationReserveMicroUsd;
    };
    const video = (maxCostMicroUsd: number) => ({
      key: 'AUDIOVISUAL_VIDEO' as never,
      maxCostMicroUsd,
    });
    await expect(raised({ finalizationReserveMicroUsd: 200n })).resolves.toBe(400n);
    await expect(raised({ finalizationReserveMicroUsd: 0n })).resolves.toBe(0n);
    // Cap 500 with 100 for an option: the report's 160 is 40% of 400, and becomes 40% of 900.
    await expect(
      raised({ finalizationReserveMicroUsd: 160n, optionCaps: [video(100)] }, [video(100)]),
    ).resolves.toBe(360n);
    await expect(
      raised({ finalizationReserveMicroUsd: 160n, optionCaps: [video(100)] }),
    ).resolves.toBe(360n);
  });

  it("keeps many top-ups at the same moment under the platform's monthly limit together", async () => {
    // Five jobs hold 500 each; each top-up adds 200. Room for two of them.
    const { pauses } = rig(2_900);
    const jobs = await Promise.all(Array.from({ length: 5 }, () => pausedJob(HOUR)));

    const outcomes = await Promise.all(jobs.map((job) => pauses.approve(job, 400)));

    expect(outcomes.filter((outcome) => outcome.accepted)).toHaveLength(2);
    expect(outcomes.filter((outcome) => outcome.noRoom)).toHaveLength(3);
    expect(extend).toHaveBeenCalledTimes(2);
    const after = await Promise.all(jobs.map((job) => read(job.id)));
    expect(after.filter((job) => job.status === PAUSED_BUDGET)).toHaveLength(3);
    expect(after.reduce((sum, job) => sum + Number(job.reservedMicroUsd), 0)).toBe(2_900);
  });

  it('counts a second limit under the same lock, and asks the owner when it does not fit', async () => {
    const { pauses } = rig(1_300);
    const running = () =>
      limitJob({
        status: RUNNING,
        leaseToken: 'mine',
        leaseUntil: later(HOUR),
        budgetChoice: 'CONTINUE_TO_SECOND_LIMIT',
        secondLimitMicroUsd: 1_400n,
      });
    const jobs = [await running(), await running()];

    await Promise.all(jobs.map((job) => pauses.atLimit(job, 'mine')));

    const after = await Promise.all(jobs.map((job) => read(job.id)));
    expect(after.map((job) => job.status).sort()).toEqual([PAUSED_BUDGET, QUEUED].sort());
    expect(extend).toHaveBeenCalledTimes(1);
  });

  it('is finished by the worker when the process that took it died', async () => {
    const { jobs, pauseRows } = rig();
    const job = await pausedJob(-1_000);
    const taken = await pauseRows.take(
      { jobId: job.id, pauseId: job.pauseId as string, revision: job.pauseRevision },
      {
        leaseToken: 'dead',
        leaseUntil: later(-1),
        finishReason: DeepJobStopReason.COST_CAP,
        overdueOnly: true,
      },
    );
    expect(taken).toBe(true);
    const claimed = await jobs.claimNext('t', new Date(), later(HOUR), 5);
    expect(claimed).toMatchObject({ id: job.id, finishReason: 'COST_CAP' });
  });

  it('does not touch a pause of a price rule this image does not run', async () => {
    const { pauses } = rig();
    const job = await pausedJob(-1_000);
    await prisma.orm.public.ResearchJob.where({ id: job.id }).updateFirst({
      pricePolicyVersion: 3,
    });
    const before = await read(job.id);
    await pauses.sweep();
    expect(await read(job.id)).toEqual(before);
  });

  const ownerPausedJob = (deadlineInMs: number): Promise<ResearchJob> =>
    limitJob({
      status: 'PAUSED_OWNER',
      pauseId: randomUUID(),
      pauseRevision: 1,
      pauseReason: 'OWNER',
      pausedAt: later(-HOUR),
      decisionDeadlineAt: later(deadlineInMs),
      ownerPauses: 1,
    });

  it('owner pause: resume, finish, cancel and the deadline together, one of them wins', async () => {
    const seen = new Set<string>();
    for (let order = 0; order < ORDERS; order += 1) {
      const { pauses } = rig();
      const job = await ownerPausedJob(Math.random() * 14 - 2);
      const [resumed, finished, cancelled] = (await together([
        () => pauses.resumeOwner(job),
        () => pauses.finish(job, DeepJobStopReason.FINISHED_BY_USER),
        () => pauses.cancel(job),
        () => pauses.sweep(),
      ])) as boolean[];
      const after = await read(job.id);
      // The deadline ends it as "finish now" does, so a finish nobody here asked for is the deadline's.
      const lapsed = !finished && after.finishReason === DeepJobStopReason.FINISHED_BY_USER;
      expect(
        [resumed, finished, cancelled, lapsed].filter(Boolean),
        `order ${String(order)} ended ${after.status}`,
      ).toHaveLength(1);
      const otherwise = cancelled ? CANCELLED : WRITING;
      expect(after.status).toBe(resumed ? QUEUED : otherwise);
      expect(after.priceMicroUsd).toBe(1_000n);
      expect(settledTimes(job)).toBe(cancelled ? 1 : 0);
      expect(extend).not.toHaveBeenCalled();
      seen.add(
        ['resume', 'finish', 'cancel', 'deadline'][
          [resumed, finished, cancelled, lapsed].indexOf(true)
        ] as string,
      );
      await empty();
    }
    expect(seen.size).toBeGreaterThan(1);
  }, 120_000);

  it('owner pause: the request and the stop write the row the sweep and the resume read', async () => {
    const { jobs, pauseRows, pauses } = rig();
    const job = await limitJob({ status: QUEUED });
    expect(await pauseRows.requestOwnerPause(job.id, 'someone-else', 3)).toBe(false);
    expect(await pauseRows.requestOwnerPause(job.id, job.userId, 0)).toBe(false);
    expect(await pauseRows.requestOwnerPause(job.id, job.userId, 3)).toBe(true);
    const lease = randomUUID();
    await jobs.claimById(job.id, lease, new Date(), later(HOUR));
    const stop = { jobId: job.id, pauseId: randomUUID(), maxHours: 2 };
    expect(await pauseRows.stopForOwner({ ...stop, leaseToken: randomUUID() })).toBe(false);
    expect(await pauseRows.stopForOwner({ ...stop, leaseToken: lease })).toBe(true);
    const paused = await read(job.id);
    expect(paused).toMatchObject({
      status: 'PAUSED_OWNER',
      pauseReason: 'OWNER',
      ownerPauses: 1,
      ownerPauseRequested: false,
      leaseToken: null,
    });
    const length = (paused.decisionDeadlineAt?.getTime() ?? 0) - (paused.pausedAt?.getTime() ?? 0);
    expect(length).toBe(2 * HOUR);
    expect(await jobs.claimNext(randomUUID(), new Date(), later(HOUR), 5)).toBeNull();
    expect(await pauseRows.listToEnd(10)).toEqual([]);
    await wait(20);
    expect(await pauses.resumeOwner(paused)).toBe(true);
    expect(await pauses.resumeOwner(paused)).toBe(false);
    const after = await read(job.id);
    expect(after).toMatchObject({ status: QUEUED, pausedAt: null, decisionDeadlineAt: null });
    expect(after.expiresAt.getTime()).toBeGreaterThan(job.expiresAt.getTime());
  });

  it('owner pause: a new focus and the dropped plan are stored with the resume, or not at all', async () => {
    const { pauses } = rig();
    const paused = await ownerPausedJob(HOUR);
    expect(await pauses.resumeOwner(paused, 'only the costs')).toBe(true);
    expect(await pauses.resumeOwner(paused, 'too late')).toBe(false);
    const after = await read(paused.id);
    expect(after).toMatchObject({ status: QUEUED, focus: 'only the costs', researchPlan: null });
    expect(after.planState).toMatchObject({ pending: [], replan: { gapRounds: 0 } });
  });
});
