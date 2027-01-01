import { requireRow } from '@claw/shared-utilities';
import { all } from '@prisma/orm-postgres/orm-client';
import { DeepResearchReportCallOutcome as Outcome } from '@claw/shared-types';

import {
  ResearchChargeStatus,
  type ResearchJob,
  ResearchJobStatus,
} from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { ResearchJobReportChargeRepository } from '../repositories/research-job-report-charge.repository';
import { ResearchJobRepository } from '../repositories/research-job.repository';
import { DeepReportFundingService } from '../services/deep-report-funding.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { addJob, connect, emptyJobs, jobById, NEWER } from './deep-price-policy-pg-harness';
import { modelRates } from './deep-report-funding-fixture';

vi.mock('../constants/deep-price-policy.constants', async (original) => ({
  ...(await original<object>()),
  DEEP_IMPLEMENTED_PRICE_POLICIES: [1, 2],
}));

/** The report's own money on real PostgreSQL. Made-up rows, a THROWAWAY database only. */
const URL = process.env['DEEP_REPORT_PG_URL'];

describe.skipIf(URL === undefined)('the reserve a report is paid from', () => {
  let prisma: PrismaDatabase;
  let charges: ResearchJobChargeRepository;
  let reportCharges: ResearchJobReportChargeRepository;

  const add = (over: Parameters<typeof addJob>[1] = {}): Promise<ResearchJob> =>
    addJob(prisma, {
      status: ResearchJobStatus.WRITING,
      pricePolicyVersion: NEWER,
      maxCostMicroUsd: 1000n,
      costMicroUsd: 300n,
      finalizationReserveMicroUsd: 200n,
      ...over,
    });
  const hold = (job: ResearchJob, operationId: string, maxMicroUsd: number) =>
    reportCharges.hold({ jobId: job.id, operationId, maxMicroUsd, modelRates: modelRates() });
  const money = async (id: string): Promise<{ held: number; cost: number; reserve: number }> => {
    const row = await jobById(prisma, id);
    return {
      held: Number(row.heldMicroUsd),
      cost: Number(row.costMicroUsd),
      reserve: Number(row.finalizationReserveMicroUsd),
    };
  };

  beforeAll(() => {
    prisma = connect(URL as string);
    charges = new ResearchJobChargeRepository(prisma as never);
    reportCharges = new ResearchJobReportChargeRepository(prisma as never);
  });
  beforeEach(async () => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await emptyJobs(prisma);
  });
  afterAll(async () => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await prisma.close();
  });

  it.each([
    [0n, 1, DeepJobHoldResult.NO_ROOM],
    [1n, 1, DeepJobHoldResult.HELD],
    [30n, 30, DeepJobHoldResult.HELD],
    [30n, 31, DeepJobHoldResult.NO_ROOM],
  ])('with %s kept a call of %i is %s', async (reserve, max, expected) => {
    const job = await add({ finalizationReserveMicroUsd: reserve });

    expect((await hold(job, 'report:a', max)).result).toBe(expected);
    const after = await money(job.id);
    expect(after.held + after.reserve).toBe(Number(reserve));
  });

  it('is never touched by a search, whatever the cap', async () => {
    for (const cap of [0n, 1n, 500n, 501n]) {
      const job = await add({
        status: ResearchJobStatus.RUNNING,
        leaseToken: 'lease',
        maxCostMicroUsd: cap,
      });
      for (let index = 0; index < 5; index += 1) {
        await charges.hold({
          jobId: job.id,
          leaseToken: 'lease',
          operationId: `search:${String(index)}`,
          lineKey: 'BASE',
          maxMicroUsd: 1,
        });
      }
      const after = await money(job.id);
      expect(after.reserve).toBe(200);
      expect(after.held).toBe(cap === 501n ? 1 : 0);
    }
  });

  it('never goes below zero with 40 calls at once', async () => {
    const job = await add();

    const results = await Promise.all(
      Array.from({ length: 40 }, (_unused, index) => hold(job, `report:${String(index)}`, 30)),
    );

    expect(results.filter(({ result }) => result === DeepJobHoldResult.HELD)).toHaveLength(6);
    expect(await money(job.id)).toEqual({ held: 180, cost: 300, reserve: 20 });
  }, 60_000);

  it('grants one operation once, also after it was given back', async () => {
    const job = await add();

    const results = await Promise.all([hold(job, 'report:a', 10), hold(job, 'report:a', 10)]);
    expect(results.map(({ result }) => result)).toEqual(
      expect.arrayContaining([DeepJobHoldResult.HELD, DeepJobHoldResult.REPEAT]),
    );
    await charges.release(job.id, 'report:a');
    expect((await hold(job, 'report:a', 10)).result).toBe(DeepJobHoldResult.REPEAT);
    expect(await money(job.id)).toEqual({ held: 0, cost: 300, reserve: 200 });
  });

  it('returns what a call did not use to the report, and never bills above the hold', async () => {
    const job = await add();
    await hold(job, 'report:a', 50);
    await hold(job, 'report:b', 50);
    await charges.settle(job.id, 'report:a', 20);
    expect(await money(job.id)).toEqual({ held: 50, cost: 320, reserve: 130 });

    await charges.settle(job.id, 'report:b', 80);
    expect(await money(job.id)).toEqual({ held: 0, cost: 370, reserve: 130 });
    const row = requireRow(
      await prisma.orm.public.ResearchJobCharge.where({ operationId: 'report:b' }).first(),
      'ResearchJobCharge',
    );
    expect(Number(row.costMicroUsd)).toBe(80);
  });

  it('keeps the hold of a call nobody can account for', async () => {
    const job = await add();
    await hold(job, 'report:a', 50);
    await charges.unknown(job.id, 'report:a', null);

    expect(await money(job.id)).toEqual({ held: 50, cost: 300, reserve: 150 });
  });

  it.each([
    ['searching', { status: ResearchJobStatus.RUNNING }],
    ['ended', { status: ResearchJobStatus.COMPLETED }],
    ['being cancelled', { cancelRequested: true }],
    ['settled', { settledAt: new Date() }],
    ['removed', { deletedAt: new Date() }],
  ])('pays nothing for a job that is %s', async (_name, over) => {
    const job = await add(over);

    expect((await hold(job, 'report:a', 1)).result).toBe(DeepJobHoldResult.NO_ROOM);
    expect((await money(job.id)).reserve).toBe(200);
  });

  it('lets a job without a limit pay, and leaves its empty reserve alone', async () => {
    const job = await add({ maxCostMicroUsd: null, finalizationReserveMicroUsd: 0n });
    expect((await hold(job, 'report:a', 50)).result).toBe(DeepJobHoldResult.HELD);
    await charges.settle(job.id, 'report:a', 20);

    expect(await money(job.id)).toEqual({ held: 0, cost: 320, reserve: 0 });
  });

  const fundingService = () =>
    new DeepReportFundingService(
      new ResearchJobRepository(prisma as never),
      reportCharges,
      charges,
      { of: async () => modelRates() } as never,
      new DeepPlannerLimitsService(),
    );
  const ask = (job: ResearchJob) => ({
    userId: job.userId,
    operationId: 'a1',
    provider: 'GEMINI',
    model: 'writer-1',
    promptTokens: 10_000,
    maxOutputTokens: 2000,
    minOutputTokens: 400,
  });

  it('answers a request whose answer was lost with the same grant and one hold (L1)', async () => {
    // Room for one call only: the repeat must not be told that the money is gone.
    const job = await add({ finalizationReserveMicroUsd: 30n });
    const funding = fundingService();

    const [first, second] = await Promise.all([
      funding.open(job.id, ask(job)),
      funding.open(job.id, ask(job)),
    ]);
    expect(first).toMatchObject({ granted: true });
    expect(second).toEqual(first);
    expect(await money(job.id)).toEqual({ held: 30, cost: 300, reserve: 0 });
  });

  it('gives back the hold of a grant that never arrived, by the name of its operation (L1)', async () => {
    const job = await add();
    const other = await add({ userId: job.userId });
    const funding = fundingService();
    await funding.open(job.id, { ...ask(job), operationId: 'a0' });
    await funding.open(job.id, ask(job));
    const lost = { userId: job.userId, operationId: 'a1', outcome: Outcome.NOT_SENT } as const;

    await expect(funding.close(other.id, lost)).rejects.toMatchObject({ status: 404 });
    await expect(funding.close(job.id, lost)).resolves.toEqual({ booked: true });
    await expect(funding.close(job.id, lost)).resolves.toEqual({ booked: false });
    // The other call keeps its hold.
    expect(await money(job.id)).toEqual({ held: 30, cost: 300, reserve: 170 });
    await expect(funding.open(job.id, ask(job))).resolves.toMatchObject({ refusal: 'REPEATED' });
  });

  it('grants, books and closes one call through the service, for its own job only', async () => {
    const job = await add();
    const other = await add({ userId: job.userId });
    const funding = fundingService();
    const answer = await funding.open(job.id, ask(job));
    if (!answer.granted) {
      throw new Error('expected a grant');
    }
    const result = {
      userId: job.userId,
      grantId: answer.grant.grantId,
      outcome: Outcome.ANSWERED,
      usage: {
        inputTokens: 5000,
        cachedInputTokens: 0,
        cacheWriteInputTokens: 0,
        outputTokens: 1000,
      },
    };

    await expect(funding.close(other.id, result)).rejects.toMatchObject({ status: 404 });
    await expect(reportCharges.countHeld(job.id)).resolves.toBe(1);
    await expect(funding.close(job.id, result)).resolves.toEqual({ booked: true });
    await expect(funding.close(job.id, result)).resolves.toEqual({ booked: false });
    await expect(reportCharges.countHeld(job.id)).resolves.toBe(0);
    expect(await money(job.id)).toEqual({ held: 0, cost: 315, reserve: 185 });
    await expect(
      prisma.orm.public.ResearchJobCharge.where({ jobId: job.id })
        .first()
        .then((row) => requireRow(row, 'ResearchJobCharge')),
    ).resolves.toMatchObject({ fromReserve: true, status: ResearchChargeStatus.SETTLED });
  });

  it('holds a second review on its own line, within its cap, and leaves the report money', async () => {
    const job = await add({
      optionCaps: [{ key: 'SECOND_REVIEW', maxCostMicroUsd: 50, plannedUnits: 1 }],
    });
    const review = (operationId: string, maxMicroUsd: number) =>
      reportCharges.hold({
        jobId: job.id,
        operationId,
        maxMicroUsd,
        modelRates: modelRates(),
        lineKey: 'SECOND_REVIEW' as never,
      });

    expect((await review('report:review', 51)).result).toBe(DeepJobHoldResult.NO_ROOM);
    expect((await review('report:review', 40)).result).toBe(DeepJobHoldResult.HELD);
    expect((await review('report:review:2', 20)).result).toBe(DeepJobHoldResult.NO_ROOM);
    expect(await money(job.id)).toEqual({ held: 40, cost: 300, reserve: 200 });
    expect(await reportCharges.countHeld(job.id)).toBe(1);
    expect(await reportCharges.find(job.id, { operationId: 'report:review' })).not.toBeNull();

    await charges.settle(job.id, 'report:review', 25);
    expect(await money(job.id)).toEqual({ held: 0, cost: 325, reserve: 200 });
    expect((await review('report:review:3', 20)).result).toBe(DeepJobHoldResult.HELD);
  });
});
