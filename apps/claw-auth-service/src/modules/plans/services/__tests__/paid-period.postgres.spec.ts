// REQ-PLAN-CREDIT-003 through the REAL applier and grant services on a REAL PostgreSQL: one payment gives one
// month of credit and one money limit, counted from the payment. Opt-in: PAID_PERIOD_PG=1 starts two throwaway
// containers and removes them again (or uses the throwaway DEEP_RESEARCH_MATRIX_PG_URL and _REDIS_URL).
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventPattern } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';

import { CreditLedgerKind } from '../../../../generated/prisma';
import { CreditWalletRepository } from '../../../credit/repositories/credit-wallet.repository';
import { CreditGrantService } from '../../../credit/services/credit-grant.service';
import {
  assignPlan,
  createUser,
  dockerAvailable,
  DOLLAR,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { EntitlementInboxRepository } from '../../../entitlements/repositories/entitlement-inbox.repository';
import { EntitlementApplierService } from '../../../entitlements/services/entitlement-applier.service';
import { EntitlementInboxService } from '../../../entitlements/services/entitlement-inbox.service';
import { WeightedUsageRepository } from '../../../quota/repositories/weighted-usage.repository';
import { PlanBillingRepository } from '../../repositories/plan-billing.repository';
import { PlansRepository } from '../../repositories/plans.repository';

// Given throwaway URLs need no docker daemon.
const ENABLED =
  process.env['PAID_PERIOD_PG'] === '1' &&
  (process.env['DEEP_RESEARCH_MATRIX_PG_URL'] !== undefined || dockerAvailable());
const DAY = 86_400_000;

describe.skipIf(!ENABLED)('paid months, on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let grants: CreditGrantService;
  let applier: EntitlementApplierService;
  let usage: WeightedUsageRepository;
  let wallets: CreditWalletRepository;

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    const p = stack.prisma as never;
    wallets = new CreditWalletRepository(p);
    applier = new EntitlementApplierService(p, {} as never);
    usage = new WeightedUsageRepository(p);
    grants = new CreditGrantService(
      stack.wallets,
      wallets,
      new PlansRepository(p),
      new PlanBillingRepository(p),
      { publishGrantRenewed: async () => Promise.resolve() } as never,
    );
  }, 300_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const clock = (iso: string): void => {
    vi.setSystemTime(new Date(iso));
  };
  const planBySlug = async (slug: string) =>
    requireRow(await stack.prisma.orm.public.Plan.where({ slug }).first(), 'Plan');
  const versionOf = async (slug: string, interval: 'MONTHLY' | 'YEARLY' = 'MONTHLY') =>
    requireRow(
      await stack.prisma.orm.public.PlanPriceVersion.where({
        activeKey: `${(await planBySlug(slug)).id}:${interval}`,
      }).first(),
      'PlanPriceVersion',
    );

  /** A billing event as payment sends it now, with a month or a year of paid time and three grace days. */
  const send = async (
    userId: string,
    slug: string,
    options: {
      sub: string;
      pattern?: EventPattern;
      interval?: 'MONTHLY' | 'YEARLY';
      until?: string;
    },
  ): Promise<void> => {
    const days = options.interval === 'YEARLY' ? 365 : 31;
    await applier.apply({
      pattern: options.pattern ?? EventPattern.BILLING_SUBSCRIPTION_ACTIVATED,
      userId,
      planId: (await planBySlug(slug)).id,
      planPriceVersionId: (await versionOf(slug, options.interval)).id,
      subscriptionId: options.sub,
      effectiveAtMs: Date.now(),
      entitlementValidUntilMs: options.until
        ? Date.parse(options.until)
        : Date.now() + (days + 3) * DAY,
      sourceEventId: randomUUID(),
    });
  };

  const walletOf = async (userId: string) => (await grants.ensureCurrentPeriod(userId)).wallet;
  const grantRows = async (userId: string) => {
    const { total } = await stack.prisma.orm.public.CreditLedgerEntry.where({
      userId,
      kind: CreditLedgerKind.PLAN_GRANT,
    })
      .where((entry) => entry.amountMicroUsd.gt(0n))
      .aggregate((agg) => ({ total: agg.count() }));
    return total;
  };
  const activeAssignments = async (userId: string) => {
    const { total } = await stack.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    }).aggregate((agg) => ({ total: agg.count() }));
    return total;
  };
  const activeAssignment = async (userId: string) =>
    requireRow(
      await stack.prisma.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' })
        .include('plan')
        .first(),
      'UserPlanAssignment',
    );
  const spend = async (userId: string, amountMicroUsd: bigint): Promise<void> => {
    const wallet = await walletOf(userId);
    await stack.wallets.applyDebit({
      userId,
      walletId: wallet.id,
      amountMicroUsd,
      kind: CreditLedgerKind.ADMIN_ADJUSTMENT,
      grantOnly: true,
      sourceEventId: null,
      actorUserId: userId,
      reason: 'test: spend from the grant',
    });
  };
  const platformCost = async (userId: string, amount: bigint): Promise<void> => {
    await usage.createPlatformCost({
      userId,
      requestId: randomUUID(),
      provider: 'GEMINI',
      model: 'm',
      surface: 'CHAT' as never,
      costMicroUsd: amount,
      occurredAt: new Date(),
    });
  };
  const costNow = async (userId: string) => usage.sumPlatformCostMicroUsd(userId, new Date());

  it('gives one grant and one limit for a payment on 30 January', async () => {
    clock('2027-01-30T10:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'pro', { sub: `a-${userId}`, until: '2027-03-03T10:00:00Z' });
    const allowance = (await walletOf(userId)).periodGrantMicroUsd;
    expect(allowance).toBeGreaterThan(DOLLAR);
    await spend(userId, DOLLAR);
    await platformCost(userId, 500n);

    for (const later of ['2027-02-01T00:00:00Z', '2027-02-28T12:00:00Z', '2027-03-02T00:00:00Z']) {
      clock(later);
      await grants.renewStalePeriods();
      const wallet = await walletOf(userId);
      expect(wallet.grantMicroUsd).toBe(allowance - DOLLAR);
      await expect(costNow(userId)).resolves.toBe(500n);
    }
    await expect(grantRows(userId)).resolves.toBe(1);
    const wallet = await walletOf(userId);
    expect(wallet.grantResetsAt.toISOString()).toBe('2027-02-28T10:00:00.000Z');
    // The release before this one grants when the stored month is behind: never inside the paid month.
    expect(wallet.periodKey >= '2027-02').toBe(true);
  });

  it('gives the full month again at once to a customer who lapsed and pays again', async () => {
    clock('2027-02-05T08:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'pro', { sub: `a-${userId}` });
    const allowance = (await walletOf(userId)).periodGrantMicroUsd;
    await spend(userId, DOLLAR);
    await platformCost(userId, 700n);
    clock('2027-03-09T08:00:00Z');
    await send(userId, 'pro', {
      sub: `a-${userId}`,
      pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
    });
    await walletOf(userId);
    clock('2027-03-10T08:00:00Z');
    await send(userId, 'pro', { sub: `b-${userId}` });
    expect((await walletOf(userId)).grantMicroUsd).toBe(allowance);
    await expect(costNow(userId)).resolves.toBe(0n);
  });

  it('gives a yearly payment twelve monthly credits', async () => {
    clock('2027-01-31T10:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'pro', {
      sub: `y-${userId}`,
      interval: 'YEARLY',
      until: '2028-02-03T10:00:00Z',
    });
    for (let day = 0; day <= 368; day += 4) {
      clock(new Date(Date.parse('2027-01-31T11:00:00Z') + day * DAY).toISOString());
      await grants.renewStalePeriods();
      await walletOf(userId);
    }
    await expect(grantRows(userId)).resolves.toBe(12);
  });

  it('gives no second credit or limit for a refund followed by a new payment', async () => {
    clock('2027-04-10T08:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'pro', { sub: `a-${userId}` });
    const allowance = (await walletOf(userId)).periodGrantMicroUsd;
    await spend(userId, DOLLAR);
    await platformCost(userId, 900n);
    for (const [refunded, next] of [
      ['a', 'b'],
      ['b', 'c'],
    ] as const) {
      clock(new Date(Date.now() + DAY).toISOString());
      await send(userId, 'pro', {
        sub: `${refunded}-${userId}`,
        pattern: EventPattern.BILLING_PAYMENT_REFUNDED,
      });
      await walletOf(userId);
      clock(new Date(Date.now() + 60_000).toISOString());
      await send(userId, 'pro', { sub: `${next}-${userId}` });
      expect((await walletOf(userId)).grantMicroUsd).toBe(allowance - DOLLAR);
      await expect(costNow(userId)).resolves.toBe(900n);
    }
    // Once that month has run out, a payment is a full one.
    clock('2027-05-13T08:00:00Z');
    await send(userId, 'pro', { sub: `d-${userId}` });
    expect((await walletOf(userId)).grantMicroUsd).toBe(allowance);
    await expect(costNow(userId)).resolves.toBe(0n);
  });

  it('ends only the plan the returned subscription bought', async () => {
    clock('2027-05-20T08:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'starter', { sub: `old-${userId}` });
    clock('2027-05-21T08:00:00Z');
    await send(userId, 'pro', { sub: `new-${userId}` });
    for (const pattern of [
      EventPattern.BILLING_PAYMENT_REFUNDED,
      EventPattern.BILLING_PAYMENT_CHARGEBACK,
    ]) {
      clock(new Date(Date.now() + 60_000).toISOString());
      await send(userId, 'starter', { sub: `old-${userId}`, pattern });
      expect((await activeAssignment(userId)).sourceSubscriptionId).toBe(`new-${userId}`);
    }
    const returned = requireRow(
      await stack.prisma.orm.public.UserPlanAssignment.where({
        userId,
        sourceSubscriptionId: `old-${userId}`,
      }).first(),
      'UserPlanAssignment',
    );
    expect(returned.paidRefundedAt).not.toBeNull();

    clock(new Date(Date.now() + 60_000).toISOString());
    await send(userId, 'pro', {
      sub: `new-${userId}`,
      pattern: EventPattern.BILLING_PAYMENT_REFUNDED,
    });
    expect((await activeAssignment(userId)).plan?.slug).toBe('free');
  });

  it('grants once for a repeated event and many callers at the start of a month', async () => {
    clock('2027-06-15T00:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'pro', { sub: `a-${userId}` });
    await Promise.all(Array.from({ length: 20 }, async () => walletOf(userId)));
    for (const pattern of [
      EventPattern.BILLING_SUBSCRIPTION_ACTIVATED,
      EventPattern.BILLING_SUBSCRIPTION_RENEWED,
    ]) {
      clock(new Date(Date.now() + DAY).toISOString());
      await send(userId, 'pro', { sub: `a-${userId}`, pattern, until: '2027-07-18T00:00:00Z' });
      await walletOf(userId);
    }
    await expect(grantRows(userId)).resolves.toBe(1);
    expect((await walletOf(userId)).grantResetsAt.toISOString()).toBe('2027-07-15T00:00:00.000Z');
  });

  it('keeps spent credit spent when the plan changes inside a paid month', async () => {
    clock('2027-08-20T00:00:00Z');
    const userId = await createUser(stack);
    const sub = `a-${userId}`;
    await send(userId, 'pro', { sub });
    const pro = (await walletOf(userId)).periodGrantMicroUsd;
    await spend(userId, DOLLAR);
    clock('2027-09-01T00:00:00Z');
    const until = '2027-09-23T00:00:00Z';
    await send(userId, 'starter', {
      sub,
      until,
      pattern: EventPattern.BILLING_SUBSCRIPTION_DOWNGRADED,
    });
    const starter = (await walletOf(userId)).periodGrantMicroUsd;
    expect((await walletOf(userId)).grantMicroUsd).toBe(starter - DOLLAR);
    clock('2027-09-02T00:00:00Z');
    await send(userId, 'pro', { sub, until, pattern: EventPattern.BILLING_SUBSCRIPTION_UPGRADED });
    // Upgraded again with 18 of the month's 31 days left: that share of the difference, never the whole plan again.
    const again = (await walletOf(userId)).grantMicroUsd;
    expect(again).toBe(starter + ((pro - starter) * 580_645n + 500_000n) / 1_000_000n - DOLLAR);
    expect(again).toBeLessThan(pro - DOLLAR);
  });

  it('leaves a subscription bought before this release on the calendar month', async () => {
    clock('2027-10-20T00:00:00Z');
    const userId = await createUser(stack);
    const plan = await planBySlug('pro');
    const sub = `old-${userId}`;
    await stack.prisma.orm.public.UserPlanAssignment.where({ userId }).updateAndCount({
      status: 'EXPIRED',
    });
    await stack.prisma.orm.public.UserPlanAssignment.create({
      userId,
      planId: plan.id,
      planPriceVersionId: (await versionOf('pro')).id,
      status: 'ACTIVE',
      grantType: 'PAID_SUBSCRIPTION',
      sourceSubscriptionId: sub,
      startsAt: new Date('2027-10-05T00:00:00Z'),
      entitlementValidUntil: new Date('2027-11-08T00:00:00Z'),
    });
    const allowance = (await walletOf(userId)).periodGrantMicroUsd;
    await spend(userId, DOLLAR);
    await platformCost(userId, 400n);
    await send(userId, 'pro', {
      sub,
      pattern: EventPattern.BILLING_SUBSCRIPTION_RENEWED,
      until: '2027-11-08T00:00:00Z',
    });
    const wallet = await walletOf(userId);
    expect(wallet.grantMicroUsd).toBe(allowance - DOLLAR);
    expect(wallet.paidPeriodStartAt).toBeNull();
    expect(wallet.grantResetsAt.toISOString()).toBe('2027-11-01T00:00:00.000Z');
    await expect(costNow(userId)).resolves.toBe(400n);
    await expect(grantRows(userId)).resolves.toBe(1);
  });

  it('finds the paid month when an older release wrote the newest row', async () => {
    clock('2027-11-25T00:00:00Z');
    const userId = await createUser(stack);
    const sub = `a-${userId}`;
    await send(userId, 'pro', { sub });
    await walletOf(userId);
    await platformCost(userId, 300n);
    const current = await activeAssignment(userId);
    await stack.prisma.orm.public.UserPlanAssignment.where({ id: current.id }).updateFirst({
      status: 'EXPIRED',
    });
    await stack.prisma.orm.public.UserPlanAssignment.create({
      userId,
      planId: current.planId,
      planPriceVersionId: current.planPriceVersionId,
      status: 'ACTIVE',
      grantType: 'PAID_SUBSCRIPTION',
      sourceSubscriptionId: sub,
      entitlementValidUntil: current.entitlementValidUntil,
    });
    clock('2027-12-02T00:00:00Z');
    await walletOf(userId);
    await expect(grantRows(userId)).resolves.toBe(1);
    await expect(costNow(userId)).resolves.toBe(300n);
  });

  it('grants an admin plan when the paid month it replaced ends', async () => {
    clock('2027-09-20T00:00:00Z');
    const userId = await createUser(stack);
    await send(userId, 'starter', { sub: `a-${userId}`, until: '2027-10-23T00:00:00Z' });
    const starter = (await walletOf(userId)).periodGrantMicroUsd;
    clock('2027-09-25T00:00:00Z');
    await new PlansRepository(stack.prisma as never).assignUserToPlan(
      userId,
      (await planBySlug('pro')).id,
      undefined,
      new Date('2028-09-25T00:00:00Z'),
      'test',
      new Date(),
    );
    expect((await walletOf(userId)).periodGrantMicroUsd).toBe(starter);
    clock('2027-10-20T01:00:00Z');
    await grants.renewStalePeriods();
    const wallet = await walletOf(userId);
    expect(wallet.periodGrantMicroUsd).toBeGreaterThan(starter);
    expect(wallet.paidPeriodStartAt).toBeNull();
  });

  // A default the owner has not confirmed yet: an upgrade adds the difference for the time left.
  it('adds the upgrade credit for the time left, once, and the full credit next month', async () => {
    clock('2027-06-01T00:00:00Z');
    const userId = await createUser(stack);
    const sub = `u-${userId}`;
    const until = '2028-06-04T00:00:00Z';
    await send(userId, 'starter', { sub, interval: 'YEARLY', until });
    const small = (await walletOf(userId)).periodGrantMicroUsd;
    await spend(userId, 1_000_000n);

    clock('2027-06-16T00:00:00Z');
    const upgraded = EventPattern.BILLING_SUBSCRIPTION_UPGRADED;
    await send(userId, 'pro', { sub, interval: 'YEARLY', until, pattern: upgraded });
    await send(userId, 'pro', { sub, interval: 'YEARLY', until, pattern: upgraded });
    await Promise.all([walletOf(userId), walletOf(userId), walletOf(userId)]);
    const after = await walletOf(userId);
    const extra = after.periodGrantMicroUsd - small;
    expect(extra).toBeGreaterThan(0n);
    expect(after.grantMicroUsd).toBe(after.periodGrantMicroUsd - 1_000_000n);
    await expect(walletOf(userId)).resolves.toMatchObject({ grantMicroUsd: after.grantMicroUsd });

    clock('2027-07-02T00:00:00Z');
    const next = await walletOf(userId);
    // Half the month was left: the upgrade added half of the difference.
    expect(next.periodGrantMicroUsd - small).toBe(extra * 2n);
    expect(next.grantMicroUsd).toBe(next.periodGrantMicroUsd);
  });

  it('leaves one active assignment when events of one payment arrive together', async () => {
    for (let run = 0; run < 8; run += 1) {
      clock('2027-08-01T00:00:00Z');
      const userId = await createUser(stack);
      const sub = `p-${run}-${userId}`;
      const events = [EventPattern.BILLING_SUBSCRIPTION_ACTIVATED, undefined, undefined, undefined];
      await Promise.all(events.map(async (pattern) => send(userId, 'pro', { sub, pattern })));
      const active = await stack.prisma.orm.public.UserPlanAssignment.where({
        userId,
        status: 'ACTIVE',
      }).all();
      expect(active).toHaveLength(1);
      expect(active[0]?.paidPeriodAnchorAt).not.toBeNull();
    }
  });

  it('takes an admin assignment and a billing event at once: no deadlock, one active', async () => {
    const plans = new PlansRepository(stack.prisma as never);
    const pro = await planBySlug('pro');
    for (let round = 0; round < 40; round += 1) {
      clock('2028-02-02T00:00:00Z');
      const userId = await createUser(stack);
      const sub = `a-${userId}`;
      await send(userId, 'pro', { sub });
      clock('2028-02-03T00:00:00Z');
      await Promise.all([
        send(userId, 'pro', { sub, pattern: EventPattern.BILLING_SUBSCRIPTION_RENEWED }),
        plans.assignUserToPlan(
          userId,
          pro.id,
          undefined,
          new Date('2029-01-01T00:00:00Z'),
          'test',
          new Date(),
        ),
      ]);
      await expect(activeAssignments(userId)).resolves.toBe(1);
    }
  });

  it('shows the paid reset date also for a plan with a money limit and no credit', async () => {
    clock('2027-11-12T00:00:00Z');
    const pro = await planBySlug('pro');
    const version = await versionOf('pro');
    const userId = await createUser(stack);
    await stack.prisma.orm.public.PlanPriceVersion.where({ id: version.id }).updateFirst({
      creditPercentBps: 0,
    });
    try {
      await send(userId, 'pro', { sub: `z-${userId}`, until: '2027-12-15T00:00:00Z' });
      const wallet = await walletOf(userId);
      expect(pro.monthlyProviderCostCeilingMicroUsd).not.toBeNull();
      expect(wallet.periodGrantMicroUsd).toBe(0n);
      expect(wallet.grantResetsAt.toISOString()).toBe('2027-12-12T00:00:00.000Z');
    } finally {
      await stack.prisma.orm.public.PlanPriceVersion.where({ id: version.id }).updateFirst({
        creditPercentBps: version.creditPercentBps,
      });
    }
  });

  it('applies a payment whose first delivery hit a database error', async () => {
    clock('2028-03-01T00:00:00Z');
    const userId = await createUser(stack);
    const inbox = new EntitlementInboxService(
      new EntitlementInboxRepository(stack.prisma as never),
      applier,
    );
    const event = {
      eventId: randomUUID(),
      schemaVersion: 1,
      producer: 'claw-payment-service',
      userId,
      planId: (await planBySlug('pro')).id,
      planPriceVersionId: (await versionOf('pro')).id,
      subscriptionId: `r-${userId}`,
      effectiveAt: new Date().toISOString(),
      entitlementValidUntil: '2028-04-04T00:00:00Z',
      correlationId: randomUUID(),
    };
    const deliver = async () => inbox.handle(EventPattern.BILLING_SUBSCRIPTION_ACTIVATED, event);
    const broken = vi.spyOn(applier, 'apply').mockRejectedValueOnce(new Error('deadlock'));
    await expect(deliver()).rejects.toThrow('deadlock');
    broken.mockRestore();
    await expect(deliver()).resolves.toBe('APPLIED');
    await expect(deliver()).resolves.toBe('DUPLICATE');
    const { total } = await stack.prisma.orm.public.UserPlanAssignment.where({ userId })
      .where((row) => row.sourceSubscriptionId.isNotNull())
      .aggregate((agg) => ({ total: agg.count() }));
    expect(total).toBe(1);
  });

  it('leaves one active plan when a plan is retired while its events arrive', async () => {
    const plans = new PlansRepository(stack.prisma as never);
    const { id: _id, createdAt: _c, updatedAt: _u, ...base } = await planBySlug('pro');
    const retiring = await stack.prisma.orm.public.Plan.create({
      ...base,
      slug: `retiring-${randomUUID()}`,
      name: 'Retiring',
      popularKey: null,
      isPopular: false,
    } as never);
    const pro = await planBySlug('pro');
    const users: string[] = [];
    const renew = async (userId: string) =>
      applier.apply({
        pattern: EventPattern.BILLING_SUBSCRIPTION_RENEWED,
        userId,
        planId: retiring.id,
        planPriceVersionId: null,
        subscriptionId: `ret-${userId}`,
        effectiveAtMs: Date.now(),
        entitlementValidUntilMs: Date.now() + 34 * DAY,
        sourceEventId: randomUUID(),
      });
    clock('2028-05-01T00:00:00Z');
    for (let index = 0; index < 12; index += 1) {
      users.push(await createUser(stack));
      await renew(users[index] as string);
    }
    clock('2028-05-02T00:00:00Z');
    await Promise.all([plans.retirePlan(retiring.id, pro.id, 5), ...users.map(renew)]);
    for (const userId of users) {
      await expect(activeAssignments(userId)).resolves.toBe(1);
    }
  });

  it('keeps the calendar month for a user who never paid', async () => {
    clock('2027-12-20T00:00:00Z');
    const userId = await createUser(stack);
    await platformCost(userId, 100n);
    clock('2028-01-01T00:00:00Z');
    await expect(costNow(userId)).resolves.toBe(0n);
    expect((await walletOf(userId)).paidPeriodStartAt).toBeNull();
  });

  // A plan given by an admin has no paid month: it keeps the calendar month.
  describe('a plan that left and came back within one month', () => {
    const given = async (userId: string, slug: string) => {
      await assignPlan(stack, userId, slug);
      return walletOf(userId);
    };
    const onPro = async () => {
      clock('2029-03-05T08:00:00Z');
      const userId = await createUser(stack);
      const allowance = (await given(userId, 'pro')).periodGrantMicroUsd;
      return { userId, allowance };
    };
    const later = (day: string) => clock(`2029-03-${day}T08:00:00Z`);

    it('gets the higher plan once across several moves, not the sum', async () => {
      const { userId, allowance } = await onPro();
      for (const slug of ['starter', 'free', 'pro', 'free', 'starter', 'free', 'pro']) {
        await given(userId, slug);
      }
      expect((await walletOf(userId)).grantMicroUsd).toBe(allowance);
    });

    it('adds nothing when the same plan is taken away and given again', async () => {
      const { userId, allowance } = await onPro();
      later('09');
      await given(userId, 'free');
      expect((await given(userId, 'pro')).grantMicroUsd).toBe(allowance);
      await given(userId, 'free');
      expect((await given(userId, 'pro')).grantMicroUsd).toBe(allowance);
    });

    it('keeps spent credit spent', async () => {
      const { userId, allowance } = await onPro();
      await spend(userId, DOLLAR);
      await given(userId, 'starter');
      await given(userId, 'free');
      expect((await given(userId, 'pro')).grantMicroUsd).toBe(allowance - DOLLAR);
      await spend(userId, allowance - DOLLAR);
      await given(userId, 'free');
      expect((await given(userId, 'pro')).grantMicroUsd).toBe(0n);
    });

    it('gives a plan that has credit its month after a month without it', async () => {
      const { userId, allowance } = await onPro();
      clock('2029-04-02T08:00:00Z');
      await given(userId, 'free');
      expect((await given(userId, 'pro')).grantMicroUsd).toBe(allowance);
    });

    it('does not grant both a paid month and a plan given in the same month', async () => {
      clock('2029-05-03T08:00:00Z');
      const userId = await createUser(stack);
      await send(userId, 'pro', { sub: `g-${userId}` });
      const allowance = (await walletOf(userId)).periodGrantMicroUsd;
      await spend(userId, DOLLAR);
      clock('2029-05-10T08:00:00Z');
      await send(userId, 'pro', {
        sub: `g-${userId}`,
        pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
      });
      await walletOf(userId);
      expect((await given(userId, 'pro')).grantMicroUsd).toBe(allowance - DOLLAR);
    });

    it('holds one allowance when a payment follows a plan given in the same month', async () => {
      const { userId, allowance } = await onPro();
      later('12');
      await send(userId, 'pro', { sub: `p-${userId}` });
      expect((await walletOf(userId)).grantMicroUsd).toBe(allowance);
    });

    it('gives a customer who lapsed and pays again on the same day the paid month', async () => {
      clock('2029-07-05T08:00:00Z');
      const userId = await createUser(stack);
      await send(userId, 'pro', { sub: `l-${userId}` });
      const allowance = (await walletOf(userId)).periodGrantMicroUsd;
      clock('2029-07-09T08:00:00Z');
      await send(userId, 'pro', {
        sub: `l-${userId}`,
        pattern: EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
      });
      expect((await walletOf(userId)).grantMicroUsd).toBe(0n);
      clock('2029-07-09T09:00:00Z');
      await send(userId, 'pro', { sub: `m-${userId}` });
      expect((await walletOf(userId)).grantMicroUsd).toBe(allowance);
    });

    it('grants once when many calls arrive together', async () => {
      const { userId, allowance } = await onPro();
      await spend(userId, DOLLAR);
      await given(userId, 'free');
      await assignPlan(stack, userId, 'pro');
      const before = await grantRows(userId);
      const seen = await Promise.all(Array.from({ length: 10 }, async () => walletOf(userId)));
      for (const wallet of seen) {
        expect(wallet.grantMicroUsd).toBe(allowance - DOLLAR);
      }
      await expect(grantRows(userId)).resolves.toBe(before + 1);
    });
  });
});
