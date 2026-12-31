// The wallet rule on a REAL PostgreSQL and Redis, with the real allowance, credit and ledger code: one charge, one
// settlement, one refund, whatever arrives together. The margin is a made-up quarter of the price.
//
// Opt-in, on throwaway databases only: DEEP_RESEARCH_MATRIX=1 starts them, or name your own with
// DEEP_RESEARCH_MATRIX_PG_URL (auth migrations applied) and DEEP_RESEARCH_MATRIX_REDIS_URL.
import { randomUUID } from 'node:crypto';
import {
  DeepResearchSettleCause as Cause,
  type DeepResearchLineFacts,
  DeepResearchPriceLineKey as Key,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type DeepResearchAdmission } from '../../../generated/prisma';
import { WALLET_SETTINGS } from './deep-research-allowance.fixture';
import {
  assignPlan,
  createUser,
  dockerAvailable,
  DOLLAR,
  emptyWallet,
  ledgerOf,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
  topUp,
} from './deep-research-money.harness';

const GIVEN =
  process.env['DEEP_RESEARCH_MATRIX_PG_URL'] !== undefined &&
  process.env['DEEP_RESEARCH_MATRIX_REDIS_URL'] !== undefined;
const ENABLED = GIVEN || (process.env['DEEP_RESEARCH_MATRIX'] === '1' && dockerAvailable());
const V2 = Policy.ACCEPTED_LIMIT;
const BUDGET = 5n * DOLLAR;
const PARALLEL = 20;
const VIDEO = { key: Key.AUDIOVISUAL_VIDEO, priceMicroUsd: 1_000_000, plannedUnits: 10 };

/** `dollars` is the customer price of the work; the platform's cost of it is three quarters. */
const used = (key: Key, dollars: number, counted = 10, done = counted): DeepResearchLineFacts => ({
  key,
  usedCostMicroUsd: Math.round(dollars * 750_000),
  ran: dollars > 0,
  countedUnits: counted,
  doneUnits: done,
});

describe.skipIf(!ENABLED)('the wallet rule on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    requireRow(
      await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).updateFirst({
        deepResearchStartAllowed: true,
      }),
      'Plan',
    );
  }, 360_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  type Service = ReturnType<MoneyStack['build']>;
  type Job = { userId: string; requestId: string };

  const service = (settings: Record<string, number> = {}): Service =>
    stack.build({ ...WALLET_SETTINGS, ...settings }, [Policy.INCLUDED_OR_BOUGHT, V2]);

  async function person(credit = 20n * DOLLAR): Promise<string> {
    const userId = await createUser(stack);
    await assignPlan(stack, userId, 'pro');
    await emptyWallet(stack, userId);
    await topUp(stack, userId, credit);
    return userId;
  }

  const admit = (job: Job, on = service()): ReturnType<Service['admit']> =>
    on.admit({
      ...job,
      confirmedPaid: true,
      budgetMicroUsd: Number(BUDGET),
      pricePolicyVersion: V2,
      options: [VIDEO],
    });

  async function running(): Promise<Job> {
    const job = { userId: await person(), requestId: `job-${randomUUID()}` };
    expect((await admit(job)).outcome).toBe(Outcome.PAID);
    return job;
  }

  const settle = (job: Job, cause: Cause, lines: DeepResearchLineFacts[]) =>
    service().settle({
      ...job,
      settlement: Settle.CONSUME,
      pricePolicyVersion: V2,
      cause,
      lines,
    });

  const rowOf = (job: Job): Promise<DeepResearchAdmission> =>
    stack.prisma.orm.public.DeepResearchAdmission.where(job)
      .first()
      .then((row) => requireRow(row, 'DeepResearchAdmission'));

  const linesOf = (admissionId: string) =>
    stack.prisma.orm.public.DeepResearchAdmissionLine.where({ admissionId })
      .orderBy([(line) => line.attempt.asc(), (line) => line.lineKey.asc()])
      .all();

  /** The ledger adds up to the wallet, no hold is open and the user is out exactly `drawn`. */
  async function expectPaid(userId: string, drawn: bigint): Promise<void> {
    const ledger = await ledgerOf(stack, userId);
    expect(ledger.drawn).toBe(drawn);
    expect(ledger.reserved).toBe(0n);
    expect(ledger.sumMicroUsd).toBe(ledger.available);
  }

  it('charges the limit once for 20 equal starts, with one set of lines', async () => {
    const job = { userId: await person(), requestId: 'job' };

    const answers = await Promise.all(Array.from({ length: PARALLEL }, () => admit(job)));

    expect(new Set(answers.map((answer) => answer.outcome))).toEqual(new Set([Outcome.PAID]));
    await expectPaid(job.userId, BUDGET);
    const lines = await linesOf((await rowOf(job)).id);
    expect(lines.map((line) => [line.lineKey, line.priceMicroUsd])).toEqual([
      [Key.AUDIOVISUAL_VIDEO, DOLLAR],
      [Key.BASE, 4n * DOLLAR],
    ]);
  });

  it('keeps many starts at the same moment under the daily limit, and gives the losers their charge back', async () => {
    const userId = await person(100n * DOLLAR);
    const limited = service({ 'auth.deepResearchUserDailyChargeCapMicroUsd': 12_000_000 });

    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        admit({ userId, requestId: `job-${String(index)}` }, limited),
      ),
    );

    expect(answers.filter((answer) => answer.outcome === Outcome.PAID)).toHaveLength(2);
    await expectPaid(userId, 10n * DOLLAR);
    // Money that came back frees the day again.
    const first = requireRow(
      await stack.prisma.orm.public.DeepResearchAdmission.where({
        userId,
        billing: 'WALLET',
        state: 'ACTIVE',
      })
        .select('requestId')
        .first(),
      'DeepResearchAdmission',
    );
    await service().settle({ userId, requestId: first.requestId, settlement: Settle.RELEASE });
    expect((await admit({ userId, requestId: 'later' }, limited)).outcome).toBe(Outcome.PAID);
  });

  it('settles once when a cancel, a report and a release race, and stores what each line came to', async () => {
    const job = await running();

    await Promise.all(
      Array.from({ length: PARALLEL }, (_, index) =>
        index % 2 === 0
          ? settle(job, Cause.CANCELLED_BY_OWNER, [used(Key.BASE, 1), used(VIDEO.key, 0.6)])
          : settle(job, Cause.DELIVERED, [used(Key.BASE, 1), used(VIDEO.key, 0.6)]),
      ),
    );
    await service().settle({ ...job, settlement: Settle.RELEASE });

    const row = await rowOf(job);
    // Whoever wins, the video is past its half and costs its whole price.
    const expected = 2_000_000n;
    expect(row.keepMicroUsd).toBe(expected);
    await expectPaid(job.userId, expected);
    const lines = await linesOf(row.id);
    expect(lines.reduce((sum, line) => sum + (line.chargedMicroUsd ?? 0n), 0n)).toBe(expected);
  });

  it('refuses facts that do not add up without ending the job, then settles the right ones', async () => {
    const job = await running();
    await expect(settle(job, Cause.DELIVERED, [used(VIDEO.key, 1)])).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_SETTLE_FACTS_INVALID',
    });
    expect(await rowOf(job)).toMatchObject({
      state: 'ACTIVE',
      settledAt: null,
      keepMicroUsd: null,
    });
    await expectPaid(job.userId, BUDGET);

    await settle(job, Cause.CANCELLED_BY_OWNER, [used(Key.BASE, 0.01)]);
    await expectPaid(job.userId, 10_000n);
  });

  // The job itself is $4 of the first limit and $6 with the top-up, so its half is $3.
  it.each([
    ['its use up to half of the raised price', Cause.DELIVERED, 3, 3_000_000],
    ['its whole raised price above half', Cause.DELIVERED, 5.5, 6_000_000],
    ['the same on a cancel', Cause.CANCELLED_BY_OWNER, 3.1, 6_000_000],
  ])('charges into an applied top-up: %s', async (_name, cause, usedDollars, charged) => {
    const job = await running();
    const row = await rowOf(job);
    const creditRequestId = `dr:${row.id}:0:x1`;
    await stack.credit.charge({
      userId: job.userId,
      creditRequestId,
      priceMicroUsd: 2n * DOLLAR,
      since: row.createdAt,
    });
    await stack.prisma.orm.public.DeepResearchBudgetExtension.create({
      admissionId: row.id,
      sequence: 1,
      approvalKey: 'key-1',
      addMicroUsd: 2n * DOLLAR,
      expectedTotalMicroUsd: 7n * DOLLAR,
      creditRequestId,
      state: 'APPLIED',
    });

    await settle(job, cause, [used(Key.BASE, usedDollars)]);

    await expectPaid(job.userId, BigInt(charged));
    const money = await service().moneyView({
      ...job,
      pricePolicyVersion: V2,
      heldCostMicroUsd: 0,
      lines: [used(Key.BASE, 0)],
    });
    expect(money).toMatchObject({
      limitMicroUsd: 7_000_000,
      final: { chargedMicroUsd: charged, returnedMicroUsd: 7_000_000 - charged },
    });
  });

  it('gives a new attempt of the same request its own lines', async () => {
    const job = await running();
    await service().settle({ ...job, settlement: Settle.RELEASE });
    await expectPaid(job.userId, 0n);
    await admit(job);
    await settle(job, Cause.DELIVERED, [used(Key.BASE, 1)]);

    await expectPaid(job.userId, DOLLAR);
    const lines = await linesOf((await rowOf(job)).id);
    expect(lines.map((line) => [line.attempt, line.chargedMicroUsd])).toEqual([
      [0, null],
      [0, null],
      [1, 0n],
      [1, DOLLAR],
    ]);
  });
});
