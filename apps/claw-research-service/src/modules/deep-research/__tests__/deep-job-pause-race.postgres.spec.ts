// The pause of a job at its accepted limit on a REAL PostgreSQL: an approval, a finish, a cancel and the deadline at
// the same moment, in many random orders. Runs only when DEEP_PAUSE_PG_URL names a THROWAWAY database with the
// research migrations applied (never dev or prod data: it empties the job tables).
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Prisma,
  type PrismaClient,
  type ResearchJob,
  ResearchJobStatus,
} from '../../../generated/prisma';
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
import { addJob, connect, emptyJobs, NEWER } from './deep-price-policy-pg-harness';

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
  let prisma: PrismaClient;
  const settle = vi.fn(async (_input: { requestId: string; settlement: string }) => {});
  const extend = vi.fn();

  const rig = () => {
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
          settings: { searchIntervalMs: 0, platformMonthlyBudgetMicroUsd: null },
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

  const limitJob = (
    over: Partial<Prisma.ResearchJobUncheckedCreateInput> = {},
  ): Promise<ResearchJob> =>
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

  const read = (id: string): Promise<ResearchJob> =>
    prisma.researchJob.findUniqueOrThrow({ where: { id } });
  const settledTimes = (job: ResearchJob): number =>
    settle.mock.calls.filter(([input]) => input.requestId === job.requestKey).length;

  const empty = async (): Promise<void> => {
    await prisma.researchJobCharge.deleteMany({});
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
  afterAll(() => prisma.$disconnect());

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
    const stop = async (over: Partial<Prisma.ResearchJobUncheckedCreateInput>, token = 'mine') => {
      const job = await limitJob({
        status: RUNNING,
        leaseToken: 'mine',
        leaseUntil: later(HOUR),
        ...over,
      });
      const stopped = await pauseRows.stopAtLimit({
        jobId: job.id,
        leaseToken: token,
        pauseId: randomUUID(),
        decisionHours: 24,
        topUp: null,
      });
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
      decisionDeadlineAt: later(-1_000),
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
      platformCommittedMicroUsd: 1_000,
    });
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
    await prisma.researchJob.update({ where: { id: job.id }, data: { pricePolicyVersion: 3 } });
    const before = await read(job.id);
    await pauses.sweep();
    expect(await read(job.id)).toEqual(before);
  });
});
