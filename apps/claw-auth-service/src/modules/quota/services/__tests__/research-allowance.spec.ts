import { vi } from 'vitest';

import {
  PlanFeatureAccessMode,
  PlanFeatureKey,
  PlanFeatureWindow,
} from '../../../../generated/prisma';
import planCatalog from '../../../../../prisma/seeders/plan-catalog.json';
import { PlansRepository } from '../../../plans/repositories/plans.repository';
import { FeaturePolicyService } from '../feature-policy.service';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

/**
 * research-service now RESERVES web search, web fetch and web extraction, so auth's answer is
 * enforced. A plan that never had a rule for them could search yesterday, and
 * must still be able to: only a configured LIMITED or DISABLED rule refuses.
 */
describe('web search and web fetch plan allowance', () => {
  const RESEARCH = [
    PlanFeatureKey.WEB_SEARCH,
    PlanFeatureKey.WEB_FETCH,
    PlanFeatureKey.WEB_EXTRACT,
  ];

  const policy = (rule: unknown) => {
    const usage = {
      reserveWithinLimit: vi.fn(async (params: { limit: number | null }) =>
        params.limit === 0 ? { held: false, used: 0 } : { held: true, record: { id: 'r1' } },
      ),
      countActive: vi.fn(async () => 0),
    };
    const planBilling = { findFeatureRule: vi.fn(async () => rule) };
    return {
      usage,
      service: new FeaturePolicyService(planBilling as never, usage as never, {} as never),
    };
  };

  const hold = (service: FeaturePolicyService, feature: PlanFeatureKey) =>
    service.reserve({
      userId: 'u1',
      planId: 'custom',
      feature,
      requestId: 'req-1',
      billingPeriodKey: null,
    });

  it.each(RESEARCH)('holds %s on a plan with no rule, uncapped', async (feature) => {
    const { service, usage } = policy(null);

    await expect(hold(service, feature)).resolves.toEqual({ ok: true, reservationId: 'r1' });
    expect(usage.reserveWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({ limit: null, window: PlanFeatureWindow.MONTH }),
    );
  });

  it.each(RESEARCH)('reads %s on a plan with no rule as allowed', async (feature) => {
    const { service } = policy(null);

    await expect(
      service.evaluate({ userId: 'u1', planId: 'custom', feature, billingPeriodKey: null }),
    ).resolves.toMatchObject({ allowed: true, limit: null });
  });

  it.each([PlanFeatureKey.COMPARE_MODE, PlanFeatureKey.PLUGIN_CALLS])(
    'still fails closed for %s with no rule',
    async (feature) => {
      const { service, usage } = policy(null);

      await expect(hold(service, feature)).resolves.toMatchObject({
        ok: false,
        reason: 'FEATURE_DISABLED',
      });
      expect(usage.reserveWithinLimit).not.toHaveBeenCalled();
    },
  );

  it('keeps a configured DISABLED rule refusing', async () => {
    const { service } = policy({
      accessMode: PlanFeatureAccessMode.DISABLED,
      limit: null,
      window: PlanFeatureWindow.MONTH,
    });

    await expect(hold(service, PlanFeatureKey.WEB_SEARCH)).resolves.toMatchObject({
      ok: false,
      reason: 'FEATURE_DISABLED',
    });
  });

  it('keeps a configured LIMITED rule capping', async () => {
    const { service, usage } = policy({
      accessMode: PlanFeatureAccessMode.LIMITED,
      limit: 7,
      window: PlanFeatureWindow.DAY,
    });

    await hold(service, PlanFeatureKey.WEB_FETCH);

    expect(usage.reserveWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 7, window: PlanFeatureWindow.DAY }),
    );
  });

  it('writes an uncapped rule for each when a plan is created', async () => {
    const upsert = vi.fn(async (_args: { create: unknown }) => ({}));
    const prisma = {
      plan: { findUnique: vi.fn(async () => ({ id: 'plan-new' })) },
      $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
        work({
          plan: { create: vi.fn(async () => ({ id: 'plan-new', maxPluginCallsPerDay: 20 })) },
          planFeatureRule: { upsert },
        }),
    };

    await new PlansRepository(prismaDouble(prisma)).create({ slug: 'x' } as never);

    for (const feature of RESEARCH) {
      expect(upsert.mock.calls.map(([args]) => args.create)).toContainEqual({
        planId: 'plan-new',
        feature,
        accessMode: PlanFeatureAccessMode.ENABLED,
        limit: null,
        window: PlanFeatureWindow.MONTH,
      });
    }
  });

  // Enforcement changes nothing for a seeded plan while this holds. A catalog
  // change that limits one of them is a product decision, made here on purpose.
  it.each(planCatalog.plans.map((plan) => [plan.slug, plan] as const))(
    'seeded plan %s allows all three without a cap',
    (_slug, plan) => {
      for (const feature of RESEARCH) {
        expect(plan.features[feature]).toEqual({
          accessMode: 'ENABLED',
          limit: null,
          window: 'MONTH',
        });
      }
    },
  );
});
