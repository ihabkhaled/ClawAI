import { randomInt, randomUUID } from 'node:crypto';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PlanFeatureKey } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  later,
  seedPlan,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { PlanAffordabilityRepository } from '../plan-affordability.repository';
import { PlanBillingRepository } from '../plan-billing.repository';
import { PlansRepository } from '../plans.repository';

const DAY = 86_400_000;

describe.skipIf(!specDatabaseUrl)('plan repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let plans: PlansRepository;
  let billing: PlanBillingRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    plans = new PlansRepository(prisma);
    billing = new PlanBillingRepository(prisma);
  });

  afterAll(async () => close());

  const planRow = async (id: string) => requireRow(await plans.findById(id), 'Plan');
  const userId = async (): Promise<string> => (await seedUser(prisma)).id;
  const price = (planId: string, amountMinor: number) =>
    billing.publishPriceSet({
      planId,
      entries: [{ billingInterval: 'MONTHLY', currency: 'USD', amountMinor, force: true }],
      createdByUserId: 'admin',
    });

  describe('PlansRepository', () => {
    it('writes a plan with its rules and keeps money columns exact', async () => {
      const slug = `spec-${randomUUID()}`;
      const created = await plans.create({
        slug,
        name: slug,
        maxPluginCallsPerDay: 4,
        maxFileGenerationsPerDay: 2,
      } as never);
      const rules = (await planRow(created.id)).featureRules ?? [];
      const rule = (feature: PlanFeatureKey) => rules.find((row) => row.feature === feature);

      expect(rule(PlanFeatureKey.PLUGIN_CALLS)).toMatchObject({ limit: 4 });
      expect(rule(PlanFeatureKey.FILE_GENERATION)).toMatchObject({ limit: 2 });
      expect(rule(PlanFeatureKey.WEB_SEARCH)).toMatchObject({ limit: null });
      expect((await plans.findBySlug(slug))?.id).toBe(created.id);

      const updated = await plans.update(created.id, {
        maxPluginCallsPerDay: 0,
        maxFileGenerationsPerDay: 'DEFAULT',
      } as never);
      const after = updated.featureRules ?? [];
      expect(after.find((row) => row.feature === PlanFeatureKey.PLUGIN_CALLS)?.accessMode).toBe(
        'DISABLED',
      );
      expect(after.some((row) => row.feature === PlanFeatureKey.FILE_GENERATION)).toBe(false);
      await plans.setActive(created.id, false);
      expect((await planRow(created.id)).isActive).toBe(false);
      await expect(plans.update('missing', { name: 'x' } as never)).rejects.toThrow('Plan');
    });

    it('lists active plans in order and reorders them', async () => {
      const first = await seedPlan(prisma);
      const second = await seedPlan(prisma);
      await plans.reorder([second.id, first.id]);

      const mine = (await plans.findAll()).filter((plan) =>
        [first.id, second.id].includes(plan.id),
      );
      expect(mine.map((plan) => plan.id)).toEqual([second.id, first.id]);
    });

    it('moves the default and the popular flag to exactly one plan', async () => {
      const first = await seedPlan(prisma, { isActive: false });
      const second = await seedPlan(prisma);

      await plans.makeDefault(first.id);
      expect(await planRow(first.id)).toMatchObject({ isDefault: true, isActive: true });
      await plans.makeDefault(second.id);
      expect((await planRow(first.id)).isDefault).toBe(false);
      expect((await planRow(second.id)).isDefault).toBe(true);
      expect((await plans.findDefault())?.isDefault).toBe(true);

      await plans.makePopular(first.id);
      await plans.makePopular(second.id);
      expect(await planRow(first.id)).toMatchObject({ isPopular: false, popularKey: null });
      expect((await planRow(second.id)).isPopular).toBe(true);
      await plans.clearPopular();
      expect(await planRow(second.id)).toMatchObject({ isPopular: false, popularKey: null });
    });

    it('replaces model access and drops duplicates', async () => {
      const plan = await seedPlan(prisma);
      const row = { provider: 'OPENAI', model: 'm' };

      const saved = await plans.replaceModelAccess(
        plan.id,
        [row, row] as never,
        'ALLOW_LIST' as never,
        ['STANDARD'],
      );
      expect(saved.modelAccess).toHaveLength(1);
      expect(saved.allowedCostClasses).toEqual(['STANDARD']);
      const emptied = await plans.replaceModelAccess(plan.id, [], 'ALLOW_ALL' as never, []);
      expect(emptied.modelAccess).toEqual([]);
    });

    it('keeps one active assignment per user and pins the price on sale', async () => {
      const free = await seedPlan(prisma);
      const paid = await seedPlan(prisma);
      const [version] = await price(paid.id, 900);
      const id = await userId();
      const now = new Date();

      await plans.assignDefaultPlan(id, free.id);
      expect((await plans.findEffectiveForUser(id, now))?.id).toBe(free.id);
      await plans.assignUserToPlan(id, paid.id, 'admin', later(now, DAY), 'gift', now);

      const effective = await plans.findEffectiveForUser(id, later(now, 1000));
      expect(effective?.pinnedPrice?.id).toBe(version?.id);
      expect(await plans.findEffectiveProvenance(id, later(now, 1000))).toEqual({
        grantType: 'ADMIN_GRANT',
        isTrial: false,
      });
      expect((await plans.findLatestAssignmentForUser(id))?.planId).toBe(paid.id);
      expect(await plans.countActiveAssignments(free.id)).toBe(0);
      expect(await plans.countActiveAssignments(paid.id)).toBe(1);
      expect(await plans.listUserIdsOnPlan(paid.id)).toEqual([id]);
      expect(await plans.findEffectiveForUser(id, later(now, 2 * DAY))).toBeNull();
      expect(await plans.findEffectiveProvenance(id, later(now, 2 * DAY))).toBeNull();
      expect(await plans.findUserMutabilityFacts(id)).toEqual({ id, isSuperAdmin: false });
      expect(await plans.findPaidPlanChanges(id, now)).toEqual([]);
    });

    it('lists every plan the subscription in force has been on', async () => {
      const small = await seedPlan(prisma);
      const big = await seedPlan(prisma);
      const id = await userId();
      const sub = randomUUID();
      const now = new Date();
      const add = (planId: string, status: 'ACTIVE' | 'EXPIRED', startsAt: Date) =>
        prisma.orm.public.UserPlanAssignment.create({
          userId: id,
          planId,
          status,
          startsAt,
          grantType: 'PAID_SUBSCRIPTION',
          sourceSubscriptionId: sub,
          entitlementValidUntil: later(now, DAY),
        });
      await add(small.id, 'EXPIRED', later(now, -2 * DAY));
      await add(big.id, 'ACTIVE', later(now, -DAY));

      const changes = await plans.findPaidPlanChanges(id, now);
      expect(changes.map((change) => change.plan.id)).toEqual([small.id, big.id]);
    });

    it('gives a trial once, then lets an administrator grant and extend it', async () => {
      const trial = await seedPlan(prisma, { isTrial: true, trialDurationDays: 3 });
      const plain = await seedPlan(prisma);
      const id = await userId();
      const now = new Date();

      expect(await plans.assignTrialPlanOnce(id, plain.id, undefined, now)).toBeNull();
      const first = await plans.assignTrialPlanOnce(id, trial.id, undefined, now);
      expect(first?.entitlementValidUntil).toEqual(later(now, 3 * DAY));
      expect(await plans.assignTrialPlanOnce(id, trial.id, undefined, now)).toBeNull();
      expect(await plans.findActiveTrialState(id)).toEqual({
        isTrial: true,
        expiresAt: later(now, 3 * DAY),
      });

      await plans.assignAdminTrialGrant(
        id,
        trial.id,
        'admin',
        later(now, 9 * DAY),
        'more',
        later(now, 1),
      );
      const assignment = requireRow(await plans.findLatestAssignmentForUser(id), 'Assignment');
      await plans.extendTrial(id, assignment.id, trial.id, later(now, 20 * DAY));
      expect((await plans.findTrialRedemption(id))?.expiresAt).toEqual(later(now, 20 * DAY));
      expect((await plans.findActiveTrialState(id))?.expiresAt).toEqual(later(now, 20 * DAY));
      await expect(plans.extendTrial(randomUUID(), assignment.id, trial.id, now)).rejects.toThrow(
        'PlanTrialRedemption',
      );
      expect(await plans.findActiveTrialState(randomUUID())).toBeNull();
    });

    it('retires a plan in batches and tracks the billing still pending', async () => {
      const order = randomInt(1_000_000, 2_000_000);
      const source = await seedPlan(prisma, { displayOrder: order });
      const target = await seedPlan(prisma, { displayOrder: order + 1 });
      expect((await plans.findRetirementReplacement(source.id))?.displayOrder).toBeGreaterThan(
        order,
      );
      expect(await plans.findRetirementReplacement('missing')).toBeNull();
      const paying = await userId();
      const free = await userId();
      await plans.assignDefaultPlan(free, source.id);
      await plans.assignDefaultPlan(paying, source.id);
      await prisma.orm.public.UserPlanAssignment.where({ userId: paying }).updateAndCount({
        sourceSubscriptionId: 'sub-1',
      });

      const result = await plans.retirePlan(source.id, target.id, 1);
      expect(result).toMatchObject({
        migratedAssignments: 2,
        billingPending: 1,
        alreadyRetired: false,
      });
      expect(await plans.retirePlan(source.id, 'ignored', 1)).toMatchObject({
        replacementPlanId: target.id,
        alreadyRetired: true,
      });
      expect((await plans.listUserIdsOnPlan(target.id)).sort()).toEqual([paying, free].sort());

      const pending = (await plans.listPendingRetirementMigrations(10_000)).filter(
        (row) => row.sourcePlanId === source.id,
      );
      expect(pending).toEqual([
        expect.objectContaining({ userId: paying, replacementPlanSlug: target.slug }),
      ]);
      const id = pending[0]?.id ?? '';
      expect(await plans.recordRetirementMigrationOutcome(id, 'APPLIED' as never, 'E')).toBe(true);
      expect(await plans.recordRetirementMigrationOutcome(id, 'APPLIED' as never)).toBe(false);
    });
  });

  describe('PlanBillingRepository and PlanAffordabilityRepository', () => {
    it('versions a price, skips an unchanged one and re-mints on new shares', async () => {
      const plan = await seedPlan(prisma);
      const entries = [
        { billingInterval: 'MONTHLY' as const, currency: 'USD', amountMinor: 500, force: false },
      ];
      const set = { planId: plan.id, entries, createdByUserId: null };

      const [first] = await billing.publishPriceSet(set);
      expect(first).toMatchObject({ version: 1, amountMinor: 500, monthlyBaseMinor: 500 });
      expect(await billing.publishPriceSet(set)).toEqual([]);
      const reshared = await billing.publishShares(plan.id, { paygCreditPercentBps: 1234 }, 'a');
      expect(reshared[0]).toMatchObject({ version: 2, creditPercentBps: 1234 });
      await billing.publishPriceSet({
        ...set,
        entries: [{ ...entries[0]!, amountMinor: 800 }],
        legacyDisplay: { priceMonthly: 8, priceYearly: null },
        discounts: { quarterlyDiscountBps: 1, semiannualDiscountBps: 2, yearlyDiscountBps: 3 },
      });

      expect((await billing.findActivePrice(plan.id, 'MONTHLY'))?.amountMinor).toBe(800);
      expect((await billing.findPriceById(first?.id ?? ''))?.isActive).toBe(false);
      expect((await billing.listPricesForPlan(plan.id)).map((row) => row.version)).toEqual([
        3, 2, 1,
      ]);
      expect(
        (await billing.listActivePrices()).filter((row) => row.planId === plan.id),
      ).toHaveLength(1);
      expect(await planRow(plan.id)).toMatchObject({ yearlyDiscountBps: 3 });
    });

    it('upserts a feature rule and reads it', async () => {
      const plan = await seedPlan(prisma);
      const rule = { accessMode: 'LIMITED' as const, limit: 2, window: 'DAY' as const };

      await billing.upsertFeatureRule(plan.id, 'WEB_SEARCH', rule);
      await billing.upsertFeatureRule(plan.id, 'WEB_SEARCH', { ...rule, limit: 7 });

      expect(await billing.findFeatureRule(plan.id, 'WEB_SEARCH')).toMatchObject({ limit: 7 });
      expect(await billing.findFeatureRule(plan.id, 'WEB_FETCH')).toBeNull();
      expect(await billing.listFeatureRules(plan.id)).toHaveLength(1);
    });

    it('lists monthly prices of plans people can be on and saves overrides', async () => {
      const repository = new PlanAffordabilityRepository(prisma);
      const plan = await seedPlan(prisma);
      const trial = await seedPlan(prisma, { isTrial: true });
      await price(plan.id, 100);
      await price(trial.id, 100);

      const listed = (await repository.listOnSaleMonthly()).map((row) => row.planId);
      expect(listed).toContain(plan.id);
      expect(listed).not.toContain(trial.id);
      await repository.saveOverrides(plan.id, ['a'], ['b', 'c']);
      expect(await planRow(plan.id)).toMatchObject({
        affordabilityShow: ['a'],
        affordabilityHide: ['b', 'c'],
      });
      await expect(repository.saveOverrides('missing', [], [])).rejects.toThrow('Plan');
    });
  });
});
