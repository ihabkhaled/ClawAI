import { requireRow } from '@claw/shared-utilities';
import { all } from '@prisma/orm-postgres/orm-client';
import {
  ResearchChargeStatus,
  type ResearchJob,
  ResearchJobStatus,
} from '../../../generated/prisma';
import type { PrismaDatabase } from '../../../generated/prisma/client';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { runLedgerKey } from '../../governance/utilities/spend-cost.utility';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { ResearchJobEvidenceRepository } from '../repositories/research-job-evidence.repository';
import { ResearchJobReportChargeRepository } from '../repositories/research-job-report-charge.repository';
import { ResearchJobChargeRepository } from '../repositories/research-job-charge.repository';
import { addJob, connect, emptyJobs, jobById, NEWER, NOW } from './deep-price-policy-pg-harness';

/**
 * The job's charge ledger on real PostgreSQL: the cap holds with two workers at once, one call is held once, and
 * every end of a hold happens once. Made-up rows, a THROWAWAY database only (every job in it is deleted).
 */
const URL = process.env['DEEP_LEDGER_PG_URL'];

describe.skipIf(URL === undefined)('the charge ledger of one job', () => {
  const clients: PrismaDatabase[] = [];
  let prisma: PrismaDatabase;
  let charges: ResearchJobChargeRepository;

  const running = (over: Parameters<typeof addJob>[1] = {}): Promise<ResearchJob> =>
    addJob(prisma, {
      status: ResearchJobStatus.RUNNING,
      leaseToken: 'lease',
      pricePolicyVersion: NEWER,
      maxCostMicroUsd: 1000n,
      ...over,
    });
  const hold = (
    job: ResearchJob,
    operationId: string,
    maxMicroUsd: number,
    using = charges,
  ): Promise<DeepJobHoldResult> =>
    using.hold({ jobId: job.id, leaseToken: 'lease', operationId, lineKey: 'BASE', maxMicroUsd });
  const money = async (id: string): Promise<{ held: number; cost: number }> => {
    const row = await jobById(prisma, id);
    return { held: Number(row.heldMicroUsd), cost: Number(row.costMicroUsd) };
  };
  const rows = (jobId: string, status?: ResearchChargeStatus): Promise<number> =>
    prisma.orm.public.ResearchJobCharge.where({
      jobId,
      ...(status === undefined ? {} : { status }),
    })
      .aggregate((agg) => ({ total: agg.count() }))
      .then((result) => result.total);

  beforeAll(() => {
    clients.push(connect(URL as string), connect(URL as string));
    [prisma] = clients as [PrismaDatabase, PrismaDatabase];
    charges = new ResearchJobChargeRepository(prisma as never);
  });
  beforeEach(async () => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await emptyJobs(prisma);
  });
  afterAll(async () => {
    await prisma.orm.public.ResearchJobCharge.where(all()).deleteAndCount();
    await Promise.all(clients.map((client) => client.close()));
  });

  it('never passes the cap with two workers holding 50 calls each at once', async () => {
    const job = await running({ costMicroUsd: 100n, finalizationReserveMicroUsd: 200n });
    const workers = clients.map((client) => new ResearchJobChargeRepository(client as never));

    const results = await Promise.all(
      workers.flatMap((worker, who) =>
        Array.from({ length: 50 }, (_unused, index) =>
          hold(job, `w${String(who)}-${String(index)}`, 30, worker),
        ),
      ),
    );

    const won = results.filter((result) => result === DeepJobHoldResult.HELD).length;
    expect(won).toBe(23);
    expect(await money(job.id)).toEqual({ held: 690, cost: 100 });
    await expect(rows(job.id)).resolves.toBe(23);
  }, 60_000);

  it.each([
    [0n, 1, DeepJobHoldResult.NO_ROOM],
    [1n, 1, DeepJobHoldResult.NO_ROOM],
    [230n, 30, DeepJobHoldResult.HELD],
    [230n, 31, DeepJobHoldResult.NO_ROOM],
  ])('keeps a report reserve of 200 out of reach under a cap of %s', async (cap, max, expected) => {
    const job = await running({ maxCostMicroUsd: cap, finalizationReserveMicroUsd: 200n });

    await expect(hold(job, 'a', max)).resolves.toBe(expected);
  });

  it('holds one call once, however often it is asked for', async () => {
    const job = await running();

    const results = await Promise.all([hold(job, 'a', 10), hold(job, 'a', 10), hold(job, 'a', 10)]);

    expect(results.filter((result) => result === DeepJobHoldResult.HELD)).toHaveLength(1);
    expect(results.filter((result) => result === DeepJobHoldResult.REPEAT)).toHaveLength(2);
    expect(await money(job.id)).toEqual({ held: 10, cost: 0 });
  });

  it('holds a released call again, and only a released one', async () => {
    const job = await running();
    await hold(job, 'a', 10);
    await charges.release(job.id, 'a');

    await expect(hold(job, 'a', 10)).resolves.toBe(DeepJobHoldResult.HELD);
    await charges.unknown(job.id, 'a', 10);
    await expect(hold(job, 'a', 10)).resolves.toBe(DeepJobHoldResult.REPEAT);
  });

  it.each([
    ['another lease', { leaseToken: 'theirs' }],
    ['a job that ended', { status: ResearchJobStatus.CANCELLED }],
  ])('holds nothing for %s', async (_name, over) => {
    const job = await running(over);

    await expect(hold(job, 'a', 10)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(rows(job.id)).resolves.toBe(0);
  });

  it('ends a hold once when a release and a settle race', async () => {
    const job = await running();
    await hold(job, 'a', 40);

    const ends = await Promise.all([
      charges.settle(job.id, 'a', 30),
      charges.release(job.id, 'a'),
      charges.settle(job.id, 'a', 30),
    ]);

    expect(ends.filter(Boolean)).toHaveLength(1);
    const after = await money(job.id);
    expect(after.held).toBe(0);
    expect([0, 30]).toContain(after.cost);
  });

  it('keeps the hold of an unknown call and never books it to the owner', async () => {
    const job = await running();
    await hold(job, 'a', 40);

    await expect(charges.unknown(job.id, 'a', 40)).resolves.toBe(true);

    expect(await money(job.id)).toEqual({ held: 40, cost: 0 });
    await expect(charges.release(job.id, 'a')).resolves.toBe(false);
    // The vendor said it did run.
    await expect(charges.settle(job.id, 'a', 35)).resolves.toBe(true);
    expect(await money(job.id)).toEqual({ held: 0, cost: 35 });
  });

  it.each([
    ['a capped job', 1000n, 40],
    ['a job without a cap', null, 90],
  ])('books at most the hold to %s and keeps the real cost on the row', async (_n, cap, cost) => {
    const job = await running({ maxCostMicroUsd: cap });
    await hold(job, 'a', 40);

    await charges.settle(job.id, 'a', 90);

    expect(await money(job.id)).toEqual({ held: 0, cost });
    await expect(
      prisma.orm.public.ResearchJobCharge.where({ jobId: job.id }).first(),
    ).resolves.toMatchObject({ costMicroUsd: 90n });
  });

  it('never changes what an ended job owes once its booking was closed', async () => {
    const [, other] = clients.map((client) => new ResearchJobChargeRepository(client as never));
    for (let round = 0; round < 40; round += 1) {
      const job = await running();
      await hold(job, 'a', 40);
      await prisma.orm.public.ResearchJob.where({ id: job.id }).updateFirst({
        status: ResearchJobStatus.CANCELLED,
      });

      const late = other?.settle(job.id, 'a', 30);
      await charges.closeOpen(job.id);
      const told = await money(job.id);
      await late;

      expect((await money(job.id)).cost).toBe(told.cost);
    }
  }, 60_000);

  it('closes what was never booked and leaves the hold', async () => {
    const job = await running();
    await hold(job, 'a', 40);

    await expect(charges.closeOpen(job.id)).resolves.toBe(1);
    await expect(charges.closeOpen(job.id)).resolves.toBe(0);

    expect(await money(job.id)).toEqual({ held: 40, cost: 0 });
    await expect(rows(job.id, ResearchChargeStatus.UNKNOWN)).resolves.toBe(1);
  });

  it('adds up each option on its own: real cost up to the hold, only what was booked', async () => {
    const job = await running({
      maxCostMicroUsd: 10_000n,
      optionCaps: [
        { key: 'AUDIOVISUAL_VIDEO', maxCostMicroUsd: 400 },
        { key: 'EXTRA_LANGUAGES', maxCostMicroUsd: 100 },
        { key: 'A_LATER_OPTION', maxCostMicroUsd: 100 },
      ],
    });
    const call = (operationId: string, lineKey: string): Promise<DeepJobHoldResult> =>
      charges.hold({ jobId: job.id, leaseToken: 'lease', operationId, lineKey, maxMicroUsd: 100 });
    for (const id of ['v1', 'v2', 'v3', 'v4']) await call(id, 'AUDIOVISUAL_VIDEO');
    await call('l1', 'EXTRA_LANGUAGES');
    await call('b1', 'BASE');
    await call('x1', 'A_LATER_OPTION');
    await charges.settle(job.id, 'v1', 60);
    await charges.settle(job.id, 'v2', 170);
    await charges.unknown(job.id, 'v3', 100);
    await charges.settle(job.id, 'b1', 50);
    await charges.settle(job.id, 'x1', 50);
    await charges.unknown(job.id, 'l1', null);

    const video = { key: 'AUDIOVISUAL_VIDEO', costMicroUsd: 160, tried: 3, done: 2 };
    const languages = { key: 'EXTRA_LANGUAGES', costMicroUsd: 0, tried: 1, done: 0 };
    await expect(charges.optionTotals(job.id)).resolves.toEqual([video, languages]);
    await expect(charges.optionTotals('no-such-job')).resolves.toEqual([]);
  });

  it('says of an option exactly what the job was charged for it, also when a call ends after the job', async () => {
    const job = await running({ optionCaps: [{ key: VIDEO, maxCostMicroUsd: 400 }] });
    for (const id of ['in-time', 'after-the-end', 'after-the-settlement']) {
      await on(job, VIDEO, id, 100);
    }
    await charges.settle(job.id, 'in-time', 60);
    await prisma.orm.public.ResearchJob.where({ id: job.id }).updateFirst({
      status: ResearchJobStatus.CANCELLED,
      finishedAt: new Date(Date.now() - 60_000),
    });
    await charges.settle(job.id, 'after-the-end', 50);
    await charges.closeOpen(job.id);
    await charges.settle(job.id, 'after-the-settlement', 70);

    const { cost } = await money(job.id);
    expect(cost).toBe(110);
    await expect(charges.optionTotals(job.id)).resolves.toEqual([
      { key: VIDEO, costMicroUsd: cost, tried: 3, done: 2 },
    ]);
  });

  it("puts a cost booked after the search on the month's spend too, once, like on the job", async () => {
    const job = await running({ finalizationReserveMicroUsd: 500n });
    const ledgerKey = runLedgerKey(job.runId);
    await prisma.orm.public.ResearchCostEntry.create({
      ledgerKey,
      origin: 'RUN',
      userId: job.userId,
      runId: job.runId,
    });
    const spent = async (): Promise<number> =>
      Number(
        requireRow(
          await prisma.orm.public.ResearchCostEntry.where({ ledgerKey }).first(),
          'ResearchCostEntry',
        ).costMicroUsd,
      );
    await hold(job, 'search', 100);
    await hold(job, 'slow', 100);
    // The copy of the job the worker holds was read before this booking.
    const stale = await jobById(prisma, job.id);
    await charges.settle(job.id, 'search', 40);
    expect(await spent()).toBe(0);

    const evidence = new ResearchJobEvidenceRepository(prisma as never);
    await expect(
      evidence.handOver({
        job: stale,
        leaseToken: 'lease',
        stopReason: DeepJobStopReason.COST_CAP,
        bundle: {} as never,
        document: {} as never,
        numbers: new Map(),
        now: new Date(),
      }),
    ).resolves.toBe(true);
    expect(await spent()).toBe(40);

    await charges.settle(job.id, 'slow', 30);
    const reports = new ResearchJobReportChargeRepository(prisma as never);
    await reports.hold({
      jobId: job.id,
      operationId: 'report:1',
      maxMicroUsd: 300,
      modelRates: {} as never,
    });
    await charges.settle(job.id, 'report:1', 250);
    await charges.settle(job.id, 'report:1', 250);
    expect((await money(job.id)).cost).toBe(320);
    expect(await spent()).toBe(320);
  });

  const on = (
    job: ResearchJob,
    lineKey: string,
    operationId: string,
    maxMicroUsd: number,
    using = charges,
  ): Promise<DeepJobHoldResult> =>
    using.hold({ jobId: job.id, leaseToken: 'lease', operationId, lineKey, maxMicroUsd });
  const VIDEO = 'AUDIOVISUAL_VIDEO';
  const withVideo = (): Promise<ResearchJob> =>
    running({
      finalizationReserveMicroUsd: 100n,
      optionCaps: [{ key: VIDEO, maxCostMicroUsd: 300 }],
    });

  it('keeps the job and its option apart: neither spends the other one, in any order', async () => {
    const job = await withVideo();

    // Cap 1000, reserve 100, option 300: the job itself has 600.
    await expect(on(job, 'BASE', 'b1', 601)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(on(job, 'BASE', 'b2', 600)).resolves.toBe(DeepJobHoldResult.HELD);
    await expect(on(job, 'BASE', 'b3', 1)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(on(job, VIDEO, 'v1', 301)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(on(job, VIDEO, 'v2', 300)).resolves.toBe(DeepJobHoldResult.HELD);
    await expect(on(job, VIDEO, 'v3', 1)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    expect(await money(job.id)).toEqual({ held: 900, cost: 0 });
    // What the job's own work reads before it searches or opens a page: only the option's part, holds included.
    await expect(charges.optionUsageOf(job.id)).resolves.toEqual(new Map([[VIDEO, 300n]]));
  });

  it('frees only the real cost of a booked call for its own line', async () => {
    const job = await withVideo();
    await on(job, VIDEO, 'v1', 300);
    await charges.settle(job.id, 'v1', 100);

    await expect(on(job, VIDEO, 'v2', 201)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(charges.optionUsageOf(job.id)).resolves.toEqual(new Map([[VIDEO, 100n]]));
    await expect(on(job, VIDEO, 'v3', 200)).resolves.toBe(DeepJobHoldResult.HELD);
    await expect(on(job, 'BASE', 'b1', 600)).resolves.toBe(DeepJobHoldResult.HELD);
  });

  it('never passes an option cap with two workers at once', async () => {
    const job = await withVideo();
    const workers = clients.map((client) => new ResearchJobChargeRepository(client as never));

    const results = await Promise.all(
      workers.flatMap((worker, who) =>
        Array.from({ length: 8 }, (_unused, index) =>
          on(job, VIDEO, `w${String(who)}-${String(index)}`, 70, worker),
        ),
      ),
    );

    expect(results.filter((result) => result === DeepJobHoldResult.HELD)).toHaveLength(4);
    expect(await money(job.id)).toEqual({ held: 280, cost: 0 });
  }, 60_000);

  it('never pays an option nobody added from the money of the job', async () => {
    const plain = await running();
    const other = await withVideo();

    await expect(on(plain, VIDEO, 'v1', 1)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(on(other, 'SECOND_REVIEW', 's1', 1)).resolves.toBe(DeepJobHoldResult.NO_ROOM);
    await expect(rows(plain.id)).resolves.toBe(0);
    expect(await money(plain.id)).toEqual({ held: 0, cost: 0 });
  });

  it('keeps a cost that arrives after the job was settled on its row only', async () => {
    const job = await running();
    await hold(job, 'a', 40);
    await prisma.orm.public.ResearchJob.where({ id: job.id }).updateFirst({ settledAt: NOW });

    await charges.settle(job.id, 'a', 35);

    expect(await money(job.id)).toEqual({ held: 0, cost: 0 });
    await expect(
      prisma.orm.public.ResearchJobCharge.where({ jobId: job.id }).first(),
    ).resolves.toMatchObject({ status: ResearchChargeStatus.SETTLED, costMicroUsd: 35n });
  });
});
