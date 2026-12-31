// Topping up a running Deep research job, on a REAL PostgreSQL and Redis with the real allowance, credit and ledger
// code: one approval key is one decision and at most one charge, whatever crashes, repeats or races. The margin is a
// made-up quarter of the price.
//
// Opt-in, on throwaway databases only: DEEP_RESEARCH_MATRIX=1 starts them, or name your own with
// DEEP_RESEARCH_MATRIX_PG_URL (auth migrations applied) and DEEP_RESEARCH_MATRIX_REDIS_URL.
import { randomUUID } from 'node:crypto';
import {
  DeepResearchSettleCause as Cause,
  type DeepResearchExtendRequest,
  type DeepResearchExtendResult,
  type DeepResearchLineFacts,
  DeepResearchPriceLineKey as Key,
  DeepResearchAdmissionOutcome as Outcome,
  PaygSurface,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchExtendRefusal as Refusal,
  DeepResearchSettlement as Settle,
  UserRole,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { and } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  type DeepResearchAdmission,
  type DeepResearchBudgetExtension,
  UserStatus,
} from '../../../generated/prisma';
import { type CreditReservationManager } from '../../credit/managers/credit-reservation.manager';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  DEEP_RESEARCH_CREDIT_MODEL,
  DEEP_RESEARCH_CREDIT_PROVIDER,
} from '../constants/deep-research-allowance.constants';
import { type DeepResearchExtensionRepository } from '../repositories/deep-research-extension.repository';
import { type DeepResearchCreditService } from '../services/deep-research-credit.service';
import { type DeepResearchExtensionService } from '../services/deep-research-extension.service';
import { sleep } from '../utilities/deep-research-decision.utility';
import { WALLET_SETTINGS } from './deep-research-allowance.fixture';
import {
  assignPlan,
  createUser,
  DAY_MS,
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
const RULES = [Policy.INCLUDED_OR_BOUGHT, V2];
const BUDGET = 5n * DOLLAR;
const ADD = 2n * DOLLAR;
const PARALLEL = 20;
const VIDEO = { key: Key.AUDIOVISUAL_VIDEO, priceMicroUsd: 1_000_000, plannedUnits: 10 };
const { settings } = authSettingsRegistry;
const DAILY_CAP = settings.deepResearchUserDailyChargeCapMicroUsd.key;
// The machine that runs this may be slow: a caller may wait long for another one's decision.
const SLOW = { [settings.deepResearchClaimWaitSeconds.key]: 30 };
const UNDECIDED = { code: 'DEEP_RESEARCH_EXTENSION_UNDECIDED' };
/** Past the time after which an undecided top-up belongs to a dead caller. */
const later = (): Date => new Date(Date.now() + 10 * 60_000);

/** `dollars` is the customer price of the work; the platform's cost of it is three quarters. */
const used = (key: Key, dollars: number): DeepResearchLineFacts => ({
  key,
  usedCostMicroUsd: Math.round(dollars * 750_000),
  ran: dollars > 0,
  countedUnits: 10,
  doneUnits: 10,
});

const appliedAt = (total: bigint): DeepResearchExtendResult => ({
  applied: true,
  totalBudgetMicroUsd: Number(total),
  maxCostMicroUsd: Number((total * 3n) / 4n),
  optionCaps: [{ key: VIDEO.key, maxCostMicroUsd: 750_000 }],
});
const refused = (refusal: Refusal): DeepResearchExtendResult => ({ applied: false, refusal });

type Insides = { credit: DeepResearchCreditService; extensions: DeepResearchExtensionRepository };
/** The parts of one service, to stop it at a chosen step. Its credit is copied: no other service is touched. */
function insidesOf(service: DeepResearchExtensionService): Insides {
  const insides = service as unknown as Insides;
  insides.credit = Object.assign(
    Object.create(Object.getPrototypeOf(insides.credit) as object) as DeepResearchCreditService,
    insides.credit,
  );
  return insides;
}
const crash = async (): Promise<never> => Promise.reject(new Error('the process died'));

describe.skipIf(!ENABLED)('a top-up of a running job, on a real PostgreSQL', () => {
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

  type Job = { userId: string; requestId: string };
  type Numbers = Record<string, number | boolean>;

  const allowance = (over: Numbers = {}) => stack.build({ ...WALLET_SETTINGS, ...over }, RULES);
  const topUps = (over: Numbers = {}): DeepResearchExtensionService =>
    stack.buildExtensions({ ...WALLET_SETTINGS, ...over }, RULES);

  async function person(credit = 20n * DOLLAR): Promise<string> {
    const userId = await createUser(stack);
    await assignPlan(stack, userId, 'pro');
    await emptyWallet(stack, userId);
    await topUp(stack, userId, credit);
    return userId;
  }

  const admit = (job: Job, over: Numbers = {}) =>
    allowance(over).admit({
      ...job,
      confirmedPaid: true,
      budgetMicroUsd: Number(BUDGET),
      pricePolicyVersion: V2,
      options: [VIDEO],
    });

  async function running(userId?: string): Promise<Job> {
    const job = { userId: userId ?? (await person()), requestId: `job-${randomUUID()}` };
    expect((await admit(job)).outcome).toBe(Outcome.PAID);
    return job;
  }

  const ask = (
    job: Job,
    over: Partial<DeepResearchExtendRequest> = {},
  ): DeepResearchExtendRequest => ({
    ...job,
    pauseId: 'pause-1',
    approvalKey: 'pause-1',
    addMicroUsd: Number(ADD),
    expectedTotalMicroUsd: Number(BUDGET + ADD),
    ...over,
  });

  const deliver = (job: Job, dollars: number, now?: Date) =>
    allowance().settle(
      {
        ...job,
        settlement: Settle.CONSUME,
        pricePolicyVersion: V2,
        cause: Cause.DELIVERED,
        lines: [used(Key.BASE, dollars)],
      },
      now,
    );
  const release = (job: Job, now?: Date) =>
    allowance().settle({ ...job, settlement: Settle.RELEASE }, now);

  const rowOf = (job: Job): Promise<DeepResearchAdmission> =>
    stack.prisma.orm.public.DeepResearchAdmission.where(job)
      .first()
      .then((row) => requireRow(row, 'DeepResearchAdmission'));
  const topUpRows = (job: Job) =>
    stack.prisma.orm.public.DeepResearchBudgetExtension.where((extension) =>
      extension.admission.some((admission) =>
        and(admission.userId.eq(job.userId), admission.requestId.eq(job.requestId)),
      ),
    );

  const topUpsOf = async (job: Job): Promise<DeepResearchBudgetExtension[]> =>
    topUpRows(job)
      .orderBy([(row) => row.attempt.asc(), (row) => row.sequence.asc()])
      .all();

  /** The ledger adds up to the wallet, no hold is open and the user is out exactly `drawn`. */
  async function expectPaid(userId: string, drawn: bigint): Promise<void> {
    const ledger = await ledgerOf(stack, userId);
    expect(ledger.drawn).toBe(drawn);
    expect(ledger.reserved).toBe(0n);
    expect(ledger.sumMicroUsd).toBe(ledger.available);
  }

  it('takes the money once, raises the limit by the terms of the job, and settles in one refund', async () => {
    const job = await running();

    expect(await topUps().extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    const second = ask(job, {
      pauseId: 'pause-2',
      approvalKey: 'pause-2',
      expectedTotalMicroUsd: Number(BUDGET + ADD * 2n),
    });
    expect(await topUps().extend(second)).toEqual(appliedAt(9n * DOLLAR));
    await expectPaid(job.userId, 9n * DOLLAR);
    // The row keeps the first limit: the settlement adds the top-ups to it.
    expect((await rowOf(job)).budgetMicroUsd).toBe(BUDGET);

    const answers = await Promise.all(
      Array.from({ length: PARALLEL }, (_, index) => deliver(job, 0.3 + index / 10)),
    );

    const keep = (await rowOf(job)).keepMicroUsd ?? 0n;
    expect(keep).toBeGreaterThan(0n);
    expect(new Set(answers.map((answer) => answer.refundedMicroUsd))).toEqual(
      new Set([Number(9n * DOLLAR - keep)]),
    );
    await expectPaid(job.userId, keep);
  });

  it('uses the terms frozen on the job, not the settings of today', async () => {
    const job = await running();
    const changed = topUps({ [settings.deepResearchGrossMarginBps.key]: 1000 });
    expect(await changed.extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
  });

  it('refuses a job that is not a running wallet job of that person, and takes nothing', async () => {
    const job = await running();
    const other = await person();
    const ended = await running();
    await deliver(ended, 1);
    const older = { userId: await person(), requestId: 'older-rule' };
    const olderStart = await stack
      .build()
      .admit({ ...older, confirmedPaid: true, budgetMicroUsd: Number(BUDGET) });
    expect(olderStart.outcome).toBe(Outcome.PAID);
    const admin = { userId: await createUser(stack, { admin: true }), requestId: 'admin-job' };
    expect((await admit(admin)).outcome).toBe(Outcome.EXEMPT);

    for (const target of [
      { ...job, userId: other },
      { ...job, requestId: 'no-such-job' },
      ended,
      older,
      admin,
    ]) {
      expect(await topUps().extend(ask(target))).toEqual(refused(Refusal.NOT_ACTIVE));
    }

    await expectPaid(job.userId, BUDGET);
    await expectPaid(other, 0n);
    await expectPaid(ended.userId, DOLLAR);
    await expectPaid(older.userId, BUDGET);
    await expectPaid(admin.userId, 0n);
    expect((await topUpRows(older).aggregate((agg) => ({ total: agg.count() }))).total).toBe(0);
  });

  it('refuses a total the person did not see', async () => {
    const job = await running();
    const wrong = ask(job, { expectedTotalMicroUsd: Number(BUDGET) });
    expect(await topUps().extend(wrong)).toEqual(refused(Refusal.CONFLICT));
    await expectPaid(job.userId, BUDGET);
  });

  it('refuses a used key with other figures and keeps its first answer', async () => {
    const job = await running();
    await topUps().extend(ask(job));

    for (const over of [
      { addMicroUsd: 1_000_000 },
      { expectedTotalMicroUsd: Number(BUDGET + ADD * 2n) },
      { pauseId: 'pause-2' },
    ]) {
      expect(await topUps().extend(ask(job, over))).toEqual(refused(Refusal.CONFLICT));
    }

    expect(await topUps().extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('says there is not enough credit, and says it again after credit was added', async () => {
    const job = await running(await person(6n * DOLLAR));
    expect(await topUps().extend(ask(job))).toEqual(refused(Refusal.NO_CREDIT));
    await expectPaid(job.userId, BUDGET);

    await topUp(stack, job.userId, 10n * DOLLAR);
    expect(await topUps().extend(ask(job))).toEqual(refused(Refusal.NO_CREDIT));
    await expectPaid(job.userId, BUDGET);

    // A new approval is a new decision.
    const again = ask(job, { approvalKey: 'pause-1:2' });
    expect(await topUps().extend(again)).toEqual(appliedAt(7n * DOLLAR));
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('never raises the limit for free when the owner became an administrator', async () => {
    const job = await running();
    requireRow(
      await stack.prisma.orm.public.User.where({ id: job.userId }).updateFirst({
        role: UserRole.ADMIN,
      }),
      'User',
    );
    expect(await topUps().extend(ask(job))).toEqual(refused(Refusal.NO_CREDIT));
    await expectPaid(job.userId, BUDGET);
  });

  it('stops at the number of top-ups allowed for one job; a refused one does not count', async () => {
    const job = await running();
    const one = topUps({ [settings.deepResearchMaxExtensionsPerJob.key]: 1 });
    await one.extend(ask(job, { approvalKey: 'wrong', expectedTotalMicroUsd: 1 }));
    expect(await one.extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    const second = ask(job, {
      approvalKey: 'second',
      expectedTotalMicroUsd: Number(BUDGET + ADD * 2n),
    });
    expect(await one.extend(second)).toEqual(refused(Refusal.LIMIT));
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('keeps the whole budget under the largest one and every top-up above the smallest', async () => {
    const job = await running(await person(100n * DOLLAR));
    const over = 16n * DOLLAR;
    const tooMuch = ask(job, {
      approvalKey: 'over',
      addMicroUsd: Number(over),
      expectedTotalMicroUsd: Number(BUDGET + over),
    });
    const tooLittle = ask(job, {
      approvalKey: 'under',
      addMicroUsd: 1,
      expectedTotalMicroUsd: Number(BUDGET) + 1,
    });
    expect(await topUps().extend(tooMuch)).toEqual(refused(Refusal.LIMIT));
    expect(await topUps().extend(tooLittle)).toEqual(refused(Refusal.LIMIT));
    await expectPaid(job.userId, BUDGET);
    // Neither used one of the job's top-ups up.
    const one = topUps({ [settings.deepResearchMaxExtensionsPerJob.key]: 1 });
    expect(await one.extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
  });

  it.each([
    [
      'a suspended account',
      async (userId: string) => {
        requireRow(
          await stack.prisma.orm.public.User.where({ id: userId }).updateFirst({
            status: UserStatus.SUSPENDED,
          }),
          'User',
        );
      },
    ],
    [
      'a plan that starts no such job any more',
      async (userId: string) => {
        await assignPlan(stack, userId, 'free');
      },
    ],
  ])('takes no more money for %s; what was decided before stays decided', async (_name, change) => {
    const job = await running();
    await topUps().extend(ask(job));
    await change(job.userId);

    const second = ask(job, {
      pauseId: 'pause-2',
      approvalKey: 'pause-2',
      expectedTotalMicroUsd: Number(BUDGET + ADD * 2n),
    });
    expect(await topUps().extend(second)).toEqual(refused(Refusal.NOT_ALLOWED));
    expect(await topUps().extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    await expectPaid(job.userId, 7n * DOLLAR);
    // The job itself ends and pays as agreed.
    await deliver(job, 1);
    await expectPaid(job.userId, DOLLAR);
  });

  it('keeps top-ups and starts of one person under the daily limit together', async () => {
    const userId = await person(100n * DOLLAR);
    const jobs = [await running(userId), await running(userId), await running(userId)];
    // Three jobs took $15: two more top-ups fit.
    const limited = { ...SLOW, [DAILY_CAP]: 19_500_000 };

    const answers = await Promise.all(jobs.map((job) => topUps(limited).extend(ask(job))));

    expect(answers.filter((answer) => answer.applied)).toHaveLength(2);
    expect(answers).toContainEqual(refused(Refusal.LIMIT));
    await expectPaid(userId, 19n * DOLLAR);
    const start = await admit({ userId, requestId: 'one-more' }, { [DAILY_CAP]: 23_000_000 });
    expect(start.outcome).toBe(Outcome.REFUSED);
    await expectPaid(userId, 19n * DOLLAR);
  });

  it('counts a top-up on its own day when its job started the day before', async () => {
    const userId = await person(100n * DOLLAR);
    const job = await running(userId);
    await stack.prisma.orm.public.DeepResearchAdmission.where(job).updateAndCount({
      claimedAt: new Date(Date.now() - DAY_MS),
    });
    const limited = topUps({ [DAILY_CAP]: 3_000_000 });
    expect(await limited.extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    const second = ask(job, {
      approvalKey: 'second',
      expectedTotalMicroUsd: Number(BUDGET + ADD * 2n),
    });
    expect(await limited.extend(second)).toEqual(refused(Refusal.LIMIT));

    // $6 of the $7 was used, so $1 of today's $2 came back.
    await deliver(job, 6);
    expect((await admit({ userId, requestId: 'a' }, { [DAILY_CAP]: 5_999_999 })).outcome).toBe(
      Outcome.REFUSED,
    );
    expect((await admit({ userId, requestId: 'b' }, { [DAILY_CAP]: 6_000_000 })).outcome).toBe(
      Outcome.PAID,
    );
  });

  it('gives 20 equal approvals one answer and one charge', async () => {
    const job = await running();
    const answers = await Promise.all(
      Array.from({ length: PARALLEL }, () => topUps(SLOW).extend(ask(job))),
    );
    expect(answers).toEqual(Array.from({ length: PARALLEL }, () => appliedAt(7n * DOLLAR)));
    await expectPaid(job.userId, 7n * DOLLAR);
    expect(await topUpsOf(job)).toHaveLength(1);
  });

  it('applies one of 20 different approvals of the same total', async () => {
    const job = await running(await person(100n * DOLLAR));
    const answers = await Promise.all(
      Array.from({ length: PARALLEL }, (_, index) =>
        topUps(SLOW).extend(ask(job, { approvalKey: `key-${String(index)}` })),
      ),
    );
    expect(answers.filter((answer) => answer.applied)).toEqual([appliedAt(7n * DOLLAR)]);
    expect(answers.filter((answer) => !answer.applied)).toEqual(
      Array.from({ length: PARALLEL - 1 }, () => refused(Refusal.CONFLICT)),
    );
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('leaves no trace when it dies before the top-up is written', async () => {
    const job = await running();
    const dying = topUps();
    vi.spyOn(insidesOf(dying).extensions, 'begin').mockImplementation(crash);
    await expect(dying.extend(ask(job))).rejects.toThrow('died');
    expect(await topUps().extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('takes nothing when it dies before the charge: asked again later, it is refused for good', async () => {
    const job = await running();
    const dying = topUps();
    vi.spyOn(insidesOf(dying).credit, 'charge').mockImplementation(crash);
    await expect(dying.extend(ask(job))).rejects.toThrow('died');

    await expect(topUps().extend(ask(job))).rejects.toMatchObject(UNDECIDED);
    expect(await topUps().extend(ask(job), later())).toEqual(refused(Refusal.CONFLICT));
    expect(await topUps().extend(ask(job))).toEqual(refused(Refusal.CONFLICT));
    await expectPaid(job.userId, BUDGET);

    const again = ask(job, { approvalKey: 'pause-1:2' });
    expect(await topUps().extend(again)).toEqual(appliedAt(7n * DOLLAR));
  });

  it('applies the charge it finds when it died after the money moved, and never charges again', async () => {
    const job = await running();
    const dying = topUps();
    vi.spyOn(insidesOf(dying).extensions, 'decide').mockImplementation(crash);
    await expect(dying.extend(ask(job))).rejects.toThrow('died');
    await expectPaid(job.userId, 7n * DOLLAR);

    await expect(topUps().extend(ask(job))).rejects.toMatchObject(UNDECIDED);
    const answers = await Promise.all(
      Array.from({ length: PARALLEL }, () => topUps(SLOW).extend(ask(job), later())),
    );
    expect(new Set(answers.map((answer) => JSON.stringify(answer)))).toEqual(
      new Set([JSON.stringify(appliedAt(7n * DOLLAR))]),
    );
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('answers the same when it died after the decision', async () => {
    const job = await running();
    const dying = topUps();
    const { extensions } = insidesOf(dying);
    const decide = extensions.decide.bind(extensions);
    vi.spyOn(extensions, 'decide').mockImplementation(async (...args) => {
      await decide(...args);
      return crash();
    });
    await expect(dying.extend(ask(job))).rejects.toThrow('died');
    expect(await topUps().extend(ask(job))).toEqual(appliedAt(7n * DOLLAR));
    await expectPaid(job.userId, 7n * DOLLAR);
  });

  it('waits for a hold left open by a crash inside the charge, then the job settles', async () => {
    const job = await running();
    const { reservations } = stack.credit as unknown as { reservations: CreditReservationManager };
    const dying = topUps();
    let reservationId = '';
    vi.spyOn(insidesOf(dying).credit, 'charge').mockImplementation(async (input) => {
      const hold = await reservations.reserve({
        userId: input.userId,
        requestId: input.creditRequestId,
        provider: DEEP_RESEARCH_CREDIT_PROVIDER,
        model: DEEP_RESEARCH_CREDIT_MODEL,
        surface: PaygSurface.DEEP_RESEARCH,
        workflow: null,
        promptTokens: 0,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: 0,
        fixedCostMicroUsd: Number(input.priceMicroUsd),
      });
      reservationId = hold.metered ? hold.reservationId : '';
      return crash();
    });
    await expect(dying.extend(ask(job))).rejects.toThrow('died');

    expect(await topUps().extend(ask(job), later())).toEqual(refused(Refusal.CONFLICT));
    expect(await deliver(job, 1, later())).toMatchObject({ refundPending: true });
    // What the credit sweeper does with a hold nobody settles.
    await reservations.release(reservationId, 'timeout');
    expect(await deliver(job, 1, later())).toMatchObject({
      refundPending: false,
      refundedMicroUsd: Number(4n * DOLLAR),
    });
    await expectPaid(job.userId, DOLLAR);
  });

  it('gives the charge back when the job ended while it was being taken', async () => {
    const job = await running();
    const slow = topUps();
    const { credit } = insidesOf(slow);
    const charge = credit.charge.bind(credit);
    vi.spyOn(credit, 'charge').mockImplementation(async (input) => {
      const paid = await charge(input);
      expect(await deliver(job, 1)).toMatchObject({ refundPending: true, refundedMicroUsd: 0 });
      return paid;
    });

    expect(await slow.extend(ask(job))).toEqual(refused(Refusal.NOT_ACTIVE));

    await expectPaid(job.userId, BUDGET);
    await deliver(job, 1);
    await expectPaid(job.userId, DOLLAR);
  });

  it('gives a late charge back when its top-up was already taken over', async () => {
    const job = await running();
    const slow = topUps();
    const { credit } = insidesOf(slow);
    const charge = credit.charge.bind(credit);
    vi.spyOn(credit, 'charge').mockImplementation(async (input) => {
      expect(await topUps().extend(ask(job), later())).toEqual(refused(Refusal.CONFLICT));
      return charge(input);
    });
    expect(await slow.extend(ask(job))).toEqual(refused(Refusal.CONFLICT));
    await expectPaid(job.userId, BUDGET);
  });

  it.each([
    ['after the charge', true],
    ['before the charge', false],
  ])('settles a job whose top-up died %s, once that is stale', async (_name, paid) => {
    const job = await running();
    const dying = topUps();
    const insides = insidesOf(dying);
    if (paid) vi.spyOn(insides.extensions, 'decide').mockImplementation(crash);
    else vi.spyOn(insides.credit, 'charge').mockImplementation(crash);
    await expect(dying.extend(ask(job))).rejects.toThrow('died');

    expect(await deliver(job, 1)).toMatchObject({ refundPending: true, refundedMicroUsd: 0 });
    const answers = await Promise.all(
      Array.from({ length: PARALLEL }, () => deliver(job, 3, later())),
    );

    // The amount was stored when the job ended; a refused top-up is no part of it.
    expect(new Set(answers.map((answer) => answer.refundedMicroUsd))).toEqual(
      new Set([Number(4n * DOLLAR)]),
    );
    expect(answers.every((answer) => !answer.refundPending)).toBe(true);
    await expectPaid(job.userId, DOLLAR);
    expect(await topUps().extend(ask(job))).toEqual(refused(Refusal.NOT_ACTIVE));
  });

  it('returns a refused charge at the settlement when the caller died before returning it', async () => {
    const job = await running();
    const dying = topUps();
    const { credit } = insidesOf(dying);
    const charge = credit.charge.bind(credit);
    vi.spyOn(credit, 'charge').mockImplementation(async (input) => {
      const paid = await charge(input);
      await release(job);
      return paid;
    });
    vi.spyOn(credit, 'refund').mockImplementation(crash);
    await expect(dying.extend(ask(job))).rejects.toThrow('died');
    await expectPaid(job.userId, ADD);

    expect(await release(job)).toMatchObject({ refundPending: false });
    await expectPaid(job.userId, 0n);
  });

  it('returns what a crash left behind in an earlier attempt, and never joins its key to the new one', async () => {
    const job = await running();
    const dying = topUps();
    vi.spyOn(insidesOf(dying).extensions, 'decide').mockImplementation(crash);
    await expect(dying.extend(ask(job))).rejects.toThrow('died');
    await release(job);
    expect((await admit(job)).outcome).toBe(Outcome.PAID);
    expect((await rowOf(job)).attempt).toBe(1);

    expect(await topUps().extend(ask(job))).toEqual(refused(Refusal.NOT_ACTIVE));
    await expectPaid(job.userId, BUDGET + ADD);
    await deliver(job, 1, later());
    await expectPaid(job.userId, DOLLAR);
  });

  it('ends in one of two exact totals when a top-up races the end of the job', async () => {
    for (let round = 0; round < 10; round += 1) {
      const job = await running();
      const end = () => (round % 2 === 0 ? deliver(job, 6) : release(job));
      const [answer] = await Promise.all([
        topUps(SLOW).extend(ask(job)),
        sleep(round * 5).then(end),
      ]);
      await end();
      // The job itself holds $4 of the first limit (the option never ran), and $6 with the top-up.
      const worked = answer.applied ? 6n * DOLLAR : 4n * DOLLAR;
      await expectPaid(job.userId, round % 2 === 0 ? worked : 0n);
    }
  }, 60_000);

  it('gives no decision for a rule this image does not have, or while the daily limit cannot be read', async () => {
    const job = await running();
    await expect(stack.buildExtensions(WALLET_SETTINGS).extend(ask(job))).rejects.toMatchObject(
      UNDECIDED,
    );
    const unread = topUps();
    const { tunables } = unread as unknown as {
      tunables: { get: (setting: { key: string }) => unknown };
    };
    const get = tunables.get.bind(tunables);
    tunables.get = (setting) => {
      if (setting.key === DAILY_CAP) throw new Error('not read yet');
      return get(setting);
    };
    await expect(unread.extend(ask(job))).rejects.toMatchObject(UNDECIDED);
    expect(await topUpsOf(job)).toHaveLength(0);
    await expectPaid(job.userId, BUDGET);
  });
});
