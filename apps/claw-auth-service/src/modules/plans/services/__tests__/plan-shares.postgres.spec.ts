// Plan credit and money limit as shares of the price, through the REAL services on a REAL PostgreSQL: release day
// changes nobody's credit or limit, and no month is granted twice. Opt-in: PLAN_SHARES_PG=1 starts two throwaway
// containers and removes them again (or uses the throwaway DEEP_RESEARCH_MATRIX_PG_URL and _REDIS_URL).
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventPattern, PaygSurface } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';

import { CreditLedgerKind, EntitlementGrantType } from '../../../../generated/prisma';
import { creditFromPayment } from '../../../credit/utilities/credit-conversion.utility';
import { planMoneyLimitMicroUsd } from '../../../credit/utilities/plan-money-limit.utility';
import { CreditWalletRepository } from '../../../credit/repositories/credit-wallet.repository';
import { CreditGrantService } from '../../../credit/services/credit-grant.service';
import {
  createUser,
  dockerAvailable,
  DOLLAR,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { EntitlementApplierService } from '../../../entitlements/services/entitlement-applier.service';
import { PlanBillingRepository } from '../../repositories/plan-billing.repository';
import { PlansRepository } from '../../repositories/plans.repository';
import { PlanIntervalPricingService } from '../plan-interval-pricing.service';
import { PlansService } from '../plans.service';

const ENABLED = process.env['PLAN_SHARES_PG'] === '1' && dockerAvailable();
const priceVersionShares = createRequire(import.meta.url)(
  '../../../../../prisma/seeders/price-version-shares.seeder.cjs',
) as { run: (client: MoneyStack['prisma']) => Promise<void> };
const OLD_MONTH = '2026-01';
const KINDS = ['ADMIN_GRANT', 'MIGRATION', 'TRIAL', 'PAID_MONTHLY', 'PAID_YEARLY'] as const;
type Kind = (typeof KINDS)[number];
const GRANT_TYPES: Record<Kind, EntitlementGrantType> = {
  ADMIN_GRANT: EntitlementGrantType.ADMIN_GRANT,
  MIGRATION: EntitlementGrantType.MIGRATION,
  TRIAL: EntitlementGrantType.FREE_DEFAULT,
  PAID_MONTHLY: EntitlementGrantType.PAID_SUBSCRIPTION,
  PAID_YEARLY: EntitlementGrantType.PAID_SUBSCRIPTION,
};
type Standing = { userId: string; slug: string; kind: Kind };

describe.skipIf(!ENABLED)('plan credit and limit shares, on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let grants: CreditGrantService;
  let plans: PlansRepository;
  let billing: PlanBillingRepository;
  let pricing: PlanIntervalPricingService;
  let applier: EntitlementApplierService;

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    const p = stack.prisma as never;
    plans = new PlansRepository(p);
    billing = new PlanBillingRepository(p);
    pricing = new PlanIntervalPricingService(plans, billing);
    applier = new EntitlementApplierService(p, {} as never);
    grants = new CreditGrantService(stack.wallets, new CreditWalletRepository(p), plans, billing, {
      publishGrantRenewed: async () => Promise.resolve(),
    } as never);
    // The later tests start from frozen price versions and Pro at 30%, whether or not the first test ran.
    const seeder = createRequire(import.meta.url)(
      '../../../../../prisma/seeders/price-version-shares.seeder.cjs',
    ) as { run: (client: MoneyStack['prisma']) => Promise<void> };
    await seeder.run(stack.prisma);
    await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).updateFirst({
      paygCreditPercentBps: 3000,
    });
  }, 300_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  const planBySlug = async (slug: string) =>
    requireRow(await stack.prisma.orm.public.Plan.where({ slug }).first(), 'Plan');
  const onSale = async (slug: string, interval: 'MONTHLY' | 'YEARLY' = 'MONTHLY') =>
    billing.findActivePrice((await planBySlug(slug)).id, interval);

  const assign = async (userId: string, slug: string, kind: Kind): Promise<void> => {
    const plan = await planBySlug(slug);
    await stack.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    }).updateAndCount({ status: 'EXPIRED' });
    const paid = kind === 'PAID_MONTHLY' || kind === 'PAID_YEARLY';
    await stack.prisma.orm.public.UserPlanAssignment.create({
      userId,
      planId: plan.id,
      status: 'ACTIVE',
      grantType: GRANT_TYPES[kind],
      entitlementValidUntil: new Date(Date.now() + 400 * 86_400_000),
      sourceSubscriptionId: paid ? `sub-${userId}` : null,
    });
  };
  const debit = async (userId: string, amountMicroUsd: bigint): Promise<void> => {
    const wallet = await stack.wallets.ensure(userId);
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
  // Calendar users: the stored month falls behind. Paid users: the payment, the grant and the spending move a
  // month and a day into the past, with the paid time still running.
  const newMonth = async (userId: string): Promise<void> => {
    const paid = await stack.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    })
      .where((row) => row.paidPeriodAnchorAt.isNotNull())
      .first();
    const earlier = (date: Date): Date => new Date(date.getTime() - 32 * 86_400_000);
    if (paid?.paidPeriodAnchorAt) {
      await stack.prisma.orm.public.UserPlanAssignment.where({ id: paid.id }).updateFirst({
        paidPeriodAnchorAt: earlier(paid.paidPeriodAnchorAt),
        paidThroughAt: new Date(Date.now() + 40 * 86_400_000),
      });
      for (const row of await stack.prisma.orm.public.CreditLedgerEntry.where({ userId }).all()) {
        await stack.prisma.orm.public.CreditLedgerEntry.where({ id: row.id }).updateFirst({
          occurredAt: earlier(row.occurredAt),
        });
      }
    }
    const wallet = requireRow(
      await stack.prisma.orm.public.UserCreditWallet.where({ userId }).first(),
      'UserCreditWallet',
    );
    await stack.prisma.orm.public.UserCreditWallet.where({ userId }).updateFirst({
      periodKey: OLD_MONTH,
      paidPeriodStartAt: wallet.paidPeriodStartAt && earlier(wallet.paidPeriodStartAt),
    });
  };
  const planOf = async (userId: string) => plans.findEffectiveForUser(userId, new Date());
  const limitOf = async (userId: string) => planMoneyLimitMicroUsd(await planOf(userId));
  const walletOf = async (userId: string) => (await grants.ensureCurrentPeriod(userId)).wallet;
  const rows = async (userId: string) => {
    const { total } = await stack.prisma.orm.public.CreditLedgerEntry.where({ userId }).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    return total;
  };
  const event = (userId: string, slug: string, over: Record<string, unknown> = {}) =>
    planBySlug(slug).then((plan) => ({
      pattern: EventPattern.BILLING_SUBSCRIPTION_ACTIVATED,
      userId,
      planId: plan.id,
      planPriceVersionId: null as string | null,
      subscriptionId: `sub-${userId}`,
      effectiveAtMs: Date.now(),
      entitlementValidUntilMs: Date.now() + 30 * 86_400_000,
      sourceEventId: randomUUID(),
      ...over,
    }));
  const buy = async (userId: string, slug: string, versionId?: string): Promise<void> => {
    const version = versionId ?? (await onSale(slug))?.id ?? null;
    await applier.apply(await event(userId, slug, { planPriceVersionId: version }));
  };
  const reprice = async (slug: string, amountMinor: number): Promise<void> => {
    await pricing.publishMonthly({
      planId: (await planBySlug(slug)).id,
      currency: 'USD',
      amountMinor,
      createdByUserId: 'admin-test',
    });
  };

  it('changes no credit and no limit on release day, for every plan and grant type', async () => {
    // An existing install on release day: no price version has frozen shares, no plan a limit share.
    await stack.prisma.orm.public.PlanPriceVersion.where((version) =>
      version.id.isNotNull(),
    ).updateAndCount({
      creditPercentBps: null,
      costLimitPercentBps: null,
      monthlyBaseMinor: null,
    });
    await stack.prisma.orm.public.Plan.where((plan) => plan.slug.isNotNull()).updateAndCount({
      costLimitPercentBps: null,
    });
    const catalog = await stack.prisma.orm.public.Plan.orderBy((plan) =>
      plan.displayOrder.asc(),
    ).all();
    const standings: Standing[] = [];
    for (const { slug } of catalog) {
      for (const kind of KINDS) {
        const userId = await createUser(stack);
        await assign(userId, slug, kind);
        const granted = (await walletOf(userId)).periodGrantMicroUsd;
        if (granted > 1n) await debit(userId, granted / 2n);
        standings.push({ userId, slug, kind });
      }
    }
    // A rate lowered mid-month before the release: the grant already made keeps its rate.
    const edited = await createUser(stack);
    await assign(edited, 'pro', 'PAID_MONTHLY');
    await walletOf(edited);
    await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).updateFirst({
      paygCreditPercentBps: 1000,
    });
    standings.push({ userId: edited, slug: 'pro', kind: 'PAID_MONTHLY' });

    const snapshot = async () =>
      Promise.all(
        standings.map(async ({ userId }) => {
          const wallet = await walletOf(userId);
          return {
            grant: wallet.grantMicroUsd,
            periodGrant: wallet.periodGrantMicroUsd,
            limit: await limitOf(userId),
            ledgerRows: await rows(userId),
          };
        }),
      );
    const before = await snapshot();
    // What the release before this one computed: the monthly price on sale times the plan's rate.
    const nextGrant = await Promise.all(
      standings.map(async ({ slug }) => {
        const plan = await planBySlug(slug);
        return creditFromPayment((await onSale(slug))?.amountMinor ?? 0, plan.paygCreditPercentBps);
      }),
    );
    const limits = await Promise.all(
      standings.map(
        async ({ slug }) => (await planBySlug(slug)).monthlyProviderCostCeilingMicroUsd,
      ),
    );

    // What every start runs on an existing database: it fills the shares and pins the unpinned.
    await priceVersionShares.run(stack.prisma);

    await expect(snapshot()).resolves.toEqual(before);
    expect(before.map((entry) => entry.limit)).toEqual(limits);
    for (const { userId } of standings) {
      await newMonth(userId);
    }
    const rolled = await snapshot();
    expect(rolled.map((entry) => entry.periodGrant)).toEqual(nextGrant);
    expect(rolled.map((entry) => entry.grant)).toEqual(nextGrant);
    expect(rolled.map((entry) => entry.limit)).toEqual(limits);
    expect(nextGrant.some((amount) => amount > 0n)).toBe(true);
    // Every assignment of a plan with a price is pinned.
    const { total: unpinned } = await stack.prisma.orm.public.UserPlanAssignment.where({
      status: 'ACTIVE',
      planPriceVersionId: null,
    })
      .where((row) => row.userId.in(standings.map((standing) => standing.userId)))
      .aggregate((agg) => ({ total: agg.count() }));
    const prices = await Promise.all(standings.map(async ({ slug }) => onSale(slug)));
    expect(unpinned).toBe(prices.filter((price) => price === null).length);
    await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).updateFirst({
      paygCreditPercentBps: 3000,
    });
  });

  it('keeps the old terms for a paid user after a price change, and gives a new buyer the new ones', async () => {
    const old = await createUser(stack);
    await buy(old, 'pro');
    const oldCredit = (await walletOf(old)).periodGrantMicroUsd;
    const oldLimit = await limitOf(old);
    const oldVersion = (await onSale('pro'))?.id as string;
    const granted = await createUser(stack);
    await plans.assignUserToPlan(
      granted,
      (await planBySlug('pro')).id,
      'admin-test',
      new Date(Date.now() + 86_400_000),
      'test',
      new Date(),
    );

    await reprice('pro', 8000);
    for (const userId of [old, granted]) {
      await walletOf(userId);
      await newMonth(userId);
      expect((await walletOf(userId)).periodGrantMicroUsd).toBe(oldCredit);
      await expect(limitOf(userId)).resolves.toBe(oldLimit);
    }
    // A checkout opened before the change and paid after it.
    const late = await createUser(stack);
    await buy(late, 'pro', oldVersion);
    expect((await walletOf(late)).periodGrantMicroUsd).toBe(oldCredit);
    const fresh = await createUser(stack);
    await buy(fresh, 'pro');
    expect((await walletOf(fresh)).periodGrantMicroUsd).toBe(creditFromPayment(8000, 3000));
  });

  it('publishes a share change as new versions for every term and applies it to new buyers only', async () => {
    const old = await createUser(stack);
    await buy(old, 'starter');
    const before = (await walletOf(old)).periodGrantMicroUsd;
    const oldLimit = await limitOf(old);
    const plan = await planBySlug('starter');
    await stack.prisma.orm.public.Plan.where({ id: plan.id }).updateFirst({
      paygCreditPercentBps: 4000,
      costLimitPercentBps: 2000,
    });
    await pricing.publishShares(plan.id, 'admin-test');
    const versions = await stack.prisma.orm.public.PlanPriceVersion.where({
      planId: plan.id,
      isActive: true,
    }).all();
    const monthly = versions.find((v) => v.billingInterval === 'MONTHLY')?.amountMinor ?? 0;
    expect(versions.length).toBeGreaterThan(1);
    expect(
      versions.map((v) => [v.creditPercentBps, v.costLimitPercentBps, v.monthlyBaseMinor]),
    ).toEqual(versions.map(() => [4000, 2000, monthly]));
    await pricing.publishShares(plan.id, 'admin-test');
    const { total } = await stack.prisma.orm.public.PlanPriceVersion.where({
      planId: plan.id,
      isActive: true,
    })
      .where((version) => version.id.in(versions.map((v) => v.id)))
      .aggregate((agg) => ({ total: agg.count() }));
    expect(total).toBe(versions.length);

    await newMonth(old);
    expect((await walletOf(old)).periodGrantMicroUsd).toBe(before);
    await expect(limitOf(old)).resolves.toBe(oldLimit);
    const yearly = await createUser(stack);
    await buy(yearly, 'starter', versions.find((v) => v.billingInterval === 'YEARLY')?.id);
    expect((await walletOf(yearly)).periodGrantMicroUsd).toBe(creditFromPayment(monthly, 4000));
    await expect(limitOf(yearly)).resolves.toBe(creditFromPayment(monthly, 2000));
  });

  it('refuses shares above the whole price in the database', async () => {
    await expect(
      stack.prisma.orm.public.Plan.where({ slug: 'starter' }).updateFirst({
        paygCreditPercentBps: 9000,
        costLimitPercentBps: 2000,
      }),
    ).rejects.toThrow();
  });

  it('never grants a month twice on downgrade, upgrade, renewal or cancel and rebuy', async () => {
    const userId = await createUser(stack);
    await buy(userId, 'pro');
    const pro = (await walletOf(userId)).periodGrantMicroUsd;
    await debit(userId, DOLLAR);
    const count = await rows(userId);

    await buy(userId, 'pro');
    expect((await walletOf(userId)).grantMicroUsd).toBe(pro - DOLLAR);
    await expect(rows(userId)).resolves.toBe(count);

    await buy(userId, 'starter');
    const starter = (await grants.resolvePeriodGrant(userId)).amountMicroUsd;
    expect((await walletOf(userId)).grantMicroUsd).toBe(starter - DOLLAR);

    // Upgraded again moments later: the difference for the time left, so just under the first Pro month.
    await buy(userId, 'pro');
    const again = (await walletOf(userId)).grantMicroUsd;
    expect(again).toBeLessThanOrEqual(pro - DOLLAR);
    expect(again).toBeGreaterThan(pro - DOLLAR - DOLLAR / 10n);

    await applier.apply(
      await event(userId, 'pro', { pattern: EventPattern.BILLING_SUBSCRIPTION_CANCELLED }),
    );
    expect((await walletOf(userId)).grantMicroUsd).toBe(0n);
    // Paying again is a new subscription: it buys its own full month (REQ-PLAN-CREDIT-003).
    await applier.apply(await event(userId, 'pro', { subscriptionId: `again-${userId}` }));
    expect((await walletOf(userId)).grantMicroUsd).toBe(pro);

    await newMonth(userId);
    expect((await walletOf(userId)).grantMicroUsd).toBeGreaterThan(0n);
  });

  it('gives nothing back when the spend was already above the smaller plan', async () => {
    const userId = await createUser(stack);
    await buy(userId, 'pro');
    const pro = (await walletOf(userId)).periodGrantMicroUsd;
    await debit(userId, pro);
    await buy(userId, 'starter');
    expect((await walletOf(userId)).grantMicroUsd).toBe(0n);
  });

  it('fills the frozen fields of seeded versions and never changes filled ones', async () => {
    const seeder = createRequire(import.meta.url)(
      '../../../../../prisma/seeders/price-version-shares.seeder.cjs',
    ) as { run: (client: MoneyStack['prisma']) => Promise<void> };
    const version = await onSale('starter');
    await stack.prisma.orm.public.PlanPriceVersion.where({ id: version?.id ?? '' }).updateFirst({
      creditPercentBps: null,
      monthlyBaseMinor: null,
    });
    const filled = await onSale('pro');

    await seeder.run(stack.prisma);

    await expect(onSale('starter')).resolves.toMatchObject({
      monthlyBaseMinor: version?.amountMinor,
    });
    await expect(onSale('pro')).resolves.toEqual(filled);
    const { total } = await stack.prisma.orm.public.PlanPriceVersion.where({
      creditPercentBps: null,
    }).aggregate((agg) => ({ total: agg.count() }));
    expect(total).toBe(0);
  });

  it('places an event without a price version: the held version, else the one on sale', async () => {
    const userId = await createUser(stack);
    await buy(userId, 'pro');
    const held = (await planOf(userId))?.pinnedPrice?.id;
    await reprice('pro', 9000);
    await applier.apply(await event(userId, 'pro'));
    expect((await planOf(userId))?.pinnedPrice?.id).toBe(held);

    const first = await createUser(stack);
    await applier.apply(await event(first, 'pro'));
    expect((await planOf(first))?.pinnedPrice?.id).toBe((await onSale('pro'))?.id);
    const wrong = await createUser(stack);
    await buy(wrong, 'pro', (await onSale('starter'))?.id);
    expect((await planOf(wrong))?.pinnedPrice?.id).toBe((await onSale('pro'))?.id);
  });

  const planService = (): PlansService =>
    new PlansService(
      plans,
      {} as never,
      { publish: async () => Promise.resolve() } as never,
      pricing,
      {} as never,
    );

  it('saves no share when its versions cannot be published', async () => {
    const before = await planBySlug('starter');
    const sale = await onSale('starter');
    // The next version number is already taken, so publishing fails.
    const blocker = await stack.prisma.orm.public.PlanPriceVersion.create({
      planId: before.id,
      billingInterval: 'MONTHLY',
      amountMinor: 1,
      version: (sale?.version ?? 0) + 1,
      isActive: false,
    });

    await expect(
      planService().updatePlan(before.id, { paygCreditPercentBps: 1234 }, 'admin-test'),
    ).rejects.toThrow();

    // The catalogue shows the plan's share, a buyer gets the version's: they must not differ.
    expect((await planBySlug('starter')).paygCreditPercentBps).toBe(before.paygCreditPercentBps);
    await expect(onSale('starter')).resolves.toEqual(sale);
    await stack.prisma.orm.public.PlanPriceVersion.where({ id: blocker.id }).deleteFirst();
    await planService().updatePlan(before.id, { paygCreditPercentBps: 1234 }, 'admin-test');
    await expect(onSale('starter')).resolves.toMatchObject({ creditPercentBps: 1234 });
  });

  it('never puts an old price back on sale when a share is saved during a price change', async () => {
    const plan = await planBySlug('pro');
    const publishShares = billing.publishShares.bind(billing);
    // The price change lands just before the share save writes.
    billing.publishShares = async (...args) => {
      await reprice('pro', 7700);
      return publishShares(...args);
    };
    try {
      await planService().updatePlan(plan.id, { paygCreditPercentBps: 2100 }, 'admin-test');
    } finally {
      billing.publishShares = publishShares;
    }

    await expect(onSale('pro')).resolves.toMatchObject({
      amountMinor: 7700,
      creditPercentBps: 2100,
    });
    await expect(onSale('pro', 'YEARLY')).resolves.toMatchObject({
      monthlyBaseMinor: 7700,
      creditPercentBps: 2100,
    });
  });

  it('keeps an open hold out of next month when the plan shrinks', async () => {
    const userId = await createUser(stack);
    await buy(userId, 'pro');
    const wallet = await walletOf(userId);
    const held = { grantMicroUsd: DOLLAR / 2n, purchasedMicroUsd: 0n };
    await debit(userId, wallet.grantMicroUsd - held.grantMicroUsd);
    const call = {
      userId,
      walletId: wallet.id,
      reservationId: randomUUID(),
      surface: PaygSurface.CHAT,
    };
    const target = { provider: 'p', model: 'm', workflow: null };
    await stack.wallets.applyHold({ ...call, ...target, requestId: randomUUID(), split: held });

    await buy(userId, 'starter');
    expect((await grants.ensureCurrentPeriod(userId)).availableMicroUsd).toBe(0n);
    await stack.wallets.applySettlement({
      ...call,
      ...target,
      held,
      actualMicroUsd: held.grantMicroUsd,
    });

    expect((await walletOf(userId)).grantMicroUsd).toBe(0n);
    await newMonth(userId);
    const next = (await grants.resolvePeriodGrant(userId)).amountMicroUsd;
    expect((await walletOf(userId)).grantMicroUsd).toBe(next);
  });

  it('pins what the release before wrote during the deploy, and changes no credit by it', async () => {
    const seeder = createRequire(import.meta.url)(
      '../../../../../prisma/seeders/price-version-shares.seeder.cjs',
    ) as { run: (client: MoneyStack['prisma']) => Promise<void> };
    const userId = await createUser(stack);
    await assign(userId, 'pro', 'PAID_MONTHLY');
    const before = await walletOf(userId);
    const pinned = await createUser(stack);
    await buy(pinned, 'pro');
    const held = (await planOf(pinned))?.pinnedPrice?.id;

    await seeder.run(stack.prisma);

    expect((await planOf(userId))?.pinnedPrice?.id).toBe((await onSale('pro'))?.id);
    const after = await walletOf(userId);
    expect(after.grantMicroUsd).toBe(before.grantMicroUsd);
    await reprice('pro', 1100);
    await seeder.run(stack.prisma);
    expect((await walletOf(userId)).grantMicroUsd).toBe(before.grantMicroUsd);
    expect((await planOf(pinned))?.pinnedPrice?.id).toBe(held);
  });
});
