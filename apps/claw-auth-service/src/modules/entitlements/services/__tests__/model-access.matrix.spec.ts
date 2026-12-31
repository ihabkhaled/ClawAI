import { describe, expect, it, vi } from 'vitest';
import { ModelCostClass, Permission, UserRole } from '@claw/shared-types';

import planCatalog from '../../../../../prisma/seeders/plan-catalog.json';
import { PlanAffordabilityService } from '../../../plans/services/plan-affordability.service';
import { type ModelTokenPrice } from '../../../plans/types/plan-affordability.types';
import { isModelHidden, isModelListed } from '../../../plans/utilities/plan-affordability.utility';
import { authSettingsRegistry } from '../../../tunable-settings/settings/auth.settings';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { EntitlementsService } from '../entitlements.service';
import { RuntimeAdmissionService } from '../runtime-admission.service';

// ADR-350 end to end inside auth: every seeded plan and an administrator, each with no credit, too little,
// just enough, $40 and a spent-down balance. Real entitlements, affordability and agent-run admission;
// only the stores (user, plan, wallet, price list) are fakes. No model is ever called.

const INSTALL = authSettingsRegistry.settings;

const astra: ModelTokenPrice = {
  provider: 'OPENAI',
  model: 'astra',
  costClass: ModelCostClass.ULTRA,
  inputPerMillionMicroUsd: 8_000_000,
  outputPerMillionMicroUsd: 40_000_000,
};
const mini: ModelTokenPrice = {
  provider: 'OPENAI',
  model: 'mini',
  costClass: ModelCostClass.CHEAP,
  inputPerMillionMicroUsd: 100_000,
  outputPerMillionMicroUsd: 400_000,
};

type SeededPlan = (typeof planCatalog.plans)[number];
const plans: SeededPlan[] = planCatalog.plans;
const onSale = plans
  .filter((plan) => plan.monthlyMinor > 0)
  .map((plan) => ({
    planId: plan.slug,
    amountMinor: plan.monthlyMinor,
    monthlyBaseMinor: plan.monthlyMinor,
    creditPercentBps: plan.paygCreditPercentBps,
    version: 1,
  }));

/**
 * Bought credit (micro-USD) each seeded plan needs for one million tokens of astra, $16 blended. Free, Starter and Plus
 * leave its class out, so the bought credit must cover all of it; Pro includes the class, so its own credit counts too.
 */
const NEEDED: Record<string, bigint> = {
  free: 16_000_000n,
  starter: 16_000_000n,
  plus: 16_000_000n,
  pro: 6_000_000n,
  team: 0n,
  scale: 0n,
  unlimited: 0n,
};

const planRow = (seed: SeededPlan): object => ({
  ...seed,
  id: seed.slug,
  dailyTokenQuota: seed.dailyTokens,
  weeklyTokenQuota: seed.weeklyTokens,
  monthlyTokenQuota: seed.monthlyTokens,
  monthlyProviderCostCeilingMicroUsd: BigInt(seed.costCeilingMicroUsd),
  affordabilityShow: [],
  affordabilityHide: [],
  modelAccess: [],
  pinnedPrice: null,
});

type Scenario = { bought: bigint; tokens?: number; role?: UserRole; off?: ModelTokenPrice };

async function world(slug: string, { bought, tokens, role = UserRole.USER, off }: Scenario) {
  const rows = [storedRow(INSTALL.planModelAffordabilityEnabled.key, 'true')];
  if (tokens !== undefined) {
    rows.push(storedRow(INSTALL.planModelAffordabilityTokens.key, String(tokens)));
  }
  const tunables = await createLoadedSettingsReader(async () => rows);
  const plan = {
    ...planRow(plans.find((entry) => entry.slug === slug) ?? plans[0]!),
    ...(off === undefined
      ? {}
      : { modelAccess: [{ provider: off.provider, model: off.model, isAllowed: false }] }),
  };
  const affordability = new PlanAffordabilityService(
    tunables,
    { list: () => Promise.resolve([astra, mini]) } as never,
    { listOnSaleMonthly: () => Promise.resolve(onSale) } as never,
    {} as never,
    { getPolicy: () => Promise.resolve({ OPENAI: true }) } as never,
  );
  const entitlements = new EntitlementsService(
    {
      findUserById: () => Promise.resolve({ id: 'u1', role, roleId: null, activePlanId: slug }),
    } as never,
    {
      resolvePermissionsForUser: () => Promise.resolve([Permission.AGENT_USE, Permission.CHAT_USE]),
    } as never,
    {
      findActiveTrialState: () => Promise.resolve(null),
      findEffectiveForUser: () => Promise.resolve(plan),
      findDefault: () => Promise.resolve(plan),
    } as never,
    {
      getSnapshot: () =>
        Promise.resolve({ dailyLimit: 1_000_000, used: 0, remaining: 1_000_000, windows: [] }),
      isProviderCostReached: () => Promise.resolve(false),
    } as never,
    {
      getBalances: () =>
        Promise.resolve({
          availableMicroUsd: bought,
          wallet: { grantMicroUsd: 0n, purchasedMicroUsd: bought, reservedMicroUsd: 0n },
        }),
    } as never,
    { isEnabled: () => Promise.resolve(true), get: () => Promise.resolve(null) } as never,
    tunables,
    affordability,
  );
  const reserve = vi.fn();
  const admission = new RuntimeAdmissionService(
    entitlements,
    { getClient: () => ({ eval: reserve }) } as never,
    {
      findRate: (_provider: string, model: string) =>
        Promise.resolve({
          isPriced: true,
          rates: { costClass: model === astra.model ? astra.costClass : mini.costClass },
        }),
    } as never,
  );
  return { entitlements, admission, reserve };
}

/** Listed for the user, and admitted or refused when asked for by name. */
async function accessTo(
  slug: string,
  scenario: Scenario,
  model: ModelTokenPrice = astra,
): Promise<{ open: boolean; openedByCredit: boolean; admitted: boolean }> {
  const { entitlements, admission, reserve } = await world(slug, scenario);
  const ent = await entitlements.getForUser('u1');
  const classOpen =
    ent.isAdmin ||
    (ent.allowedCostClasses as string[]).includes(model.costClass) ||
    isModelListed(ent.creditUnlockedModels, model.provider, model.model);
  await admission
    .reserve({
      userId: 'u1',
      requestId: 'req-00000001',
      provider: model.provider,
      model: model.model,
      estimatedTokens: 10,
    })
    .catch(() => undefined);
  return {
    open: classOpen && !isModelHidden(ent.hiddenModels, model.provider, model.model),
    openedByCredit: isModelListed(ent.creditUnlockedModels, model.provider, model.model),
    admitted: reserve.mock.calls.length > 0,
  };
}

const paidByCredit = plans.map((plan) => plan.slug).filter((slug) => (NEEDED[slug] ?? 0n) > 0n);
const includedByPlan = plans.map((plan) => plan.slug).filter((slug) => NEEDED[slug] === 0n);
const SHUT = { open: false, openedByCredit: false, admitted: false };
const OPENED = { open: true, openedByCredit: true, admitted: true };

describe('model access by plan price and bought credit (ADR-350), every user type', () => {
  it('covers every seeded plan', () => {
    expect(plans.map((plan) => plan.slug).sort()).toEqual(Object.keys(NEEDED).sort());
  });

  it.each(paidByCredit)(
    '%s: shut with no or too little credit, opened by enough, shut once spent',
    async (slug) => {
      const needed = NEEDED[slug] ?? 0n;
      expect(await accessTo(slug, { bought: 0n })).toEqual(SHUT);
      expect(await accessTo(slug, { bought: needed - 1n })).toEqual(SHUT);
      expect(await accessTo(slug, { bought: needed })).toEqual(OPENED);
      expect(await accessTo(slug, { bought: 40_000_000n })).toEqual(OPENED);
      expect(await accessTo(slug, { bought: 3_000_000n })).toEqual(SHUT);
    },
  );

  it.each(includedByPlan)(
    '%s: the plan itself affords it; bought credit marks nothing',
    async (slug) => {
      const included = { open: true, openedByCredit: false, admitted: true };
      expect(await accessTo(slug, { bought: 0n })).toEqual(included);
      expect(await accessTo(slug, { bought: 40_000_000n })).toEqual(included);
    },
  );

  it.each(plans.filter((plan) => plan.modelAccessMode === 'ALLOW_COST_CLASSES').map((p) => p.slug))(
    '%s: a model an administrator switched off stays shut, bought credit or not',
    async (slug) => {
      for (const [bought, model] of [
        [0n, mini],
        [40_000_000n, mini],
        [40_000_000n, astra],
      ] as const) {
        const access = await accessTo(slug, { bought, off: model }, model);
        expect(access).toMatchObject({ open: false, admitted: false });
      }
    },
  );

  it.each(plans.map((plan) => plan.slug))('%s: a cheap model needs no credit', async (slug) => {
    expect(await accessTo(slug, { bought: 0n }, mini)).toEqual({
      open: true,
      openedByCredit: false,
      admitted: true,
    });
  });

  it('gives an administrator every model with no credit and marks none', async () => {
    expect(await accessTo('free', { bought: 0n, role: UserRole.ADMIN })).toEqual({
      open: true,
      openedByCredit: false,
      admitted: true,
    });
  });

  it('follows the admin token threshold, one million by default', async () => {
    expect(INSTALL.planModelAffordabilityTokens.default).toBe(1_000_000);
    // $10 of Pro plan credit buys 625,000 tokens of astra.
    expect((await accessTo('pro', { bought: 0n, tokens: 625_000 })).admitted).toBe(true);
    expect((await accessTo('pro', { bought: 0n, tokens: 625_001 })).admitted).toBe(false);
    expect((await accessTo('starter', { bought: 40_000_000n, tokens: 5_000_000 })).admitted).toBe(
      false,
    );
  });
});
