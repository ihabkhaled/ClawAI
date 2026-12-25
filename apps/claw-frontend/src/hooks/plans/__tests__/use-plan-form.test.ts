import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PlanLifecycleStatus } from '@/enums';
import { usePlanForm } from '@/hooks/plans/use-plan-form';
import type { PlanView } from '@/types';

const seedPlan = {
  id: 'pl1',
  name: 'Pro',
  slug: 'pro',
  description: 'Pro tier',
  priceMonthly: 19,
  priceYearly: 190,
  currency: 'USD',
  displayOrder: 2,
  isDefault: false,
  isPopular: false,
  isActive: true,
  isPublic: true,
  isTrial: true,
  trialDurationDays: 30,
  lifecycleStatus: PlanLifecycleStatus.ACTIVE,
  replacementPlanId: null,
  retiredAt: null,
  dailyTokenQuota: 100000,
  weeklyTokenQuota: 20_000,
  monthlyTokenQuota: 2000000,
  monthlyProviderCostCeilingMicroUsd: null,
  paygCreditPercentBps: 3000,
  maxChatsPerDay: 50,
  maxMessagesPerDay: 500,
  maxWorkspaceConnections: 10,
  maxContextPacks: 5,
  maxMemoryItems: 100,
  maxVideoSeconds: 600,
  maxInstalledPlugins: 50,
  maxUserMcpServers: 10,
  maxPluginCallsPerDay: 300,
  allowCompareMode: true,
  allowJudgeMode: false,
  allowResearchMode: true,
  allowCriticReview: false,
  allowWorkspaces: true,
  allowMemory: true,
  allowContextPacks: false,
  allowConsensusMode: true,
  allowEscalationChain: false,
  allowRepairLab: false,
  allowTaskDecomposer: true,
  allowBestOfN: true,
  allowVerifier: false,
  allowPipelineLab: false,
  allowCostEnsemble: false,
  allowRolePack: false,
  allowImageGeneration: true,
  allowHelperVision: true,
  allowTextToSpeech: true,
  allowPlugins: true,
  modelAccess: [],
  createdAt: '2026-05-01T00:00:00.000Z',
  updatedAt: '2026-05-01T00:00:00.000Z',
} satisfies PlanView;

describe('usePlanForm', () => {
  it('starts from blank defaults when no initial plan', () => {
    const { result } = renderHook(() => usePlanForm(null));
    expect(result.current.state.name).toBe('');
    expect(result.current.fieldErrors).toEqual({});
  });

  it('seeds state from an initial plan, mapping nullables to strings', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    expect(result.current.state.name).toBe('Pro');
    expect(result.current.state.monthlyTokenQuota).toBe('2000000');
    expect(result.current.state.weeklyTokenQuota).toBe('20000');
    expect(result.current.state.allowJudgeMode).toBe(false);
    expect(result.current.state.isTrial).toBe(true);
  });

  const planOwnPrice = { ...seedPlan, deepResearchOveragePriceMicroUsd: 2_500_000 };
  const planNoPrice = { ...seedPlan, deepResearchOveragePriceMicroUsd: null };

  it("seeds the plan's own Deep research price as dollars, and blank when it uses the global one", () => {
    const own = renderHook(() => usePlanForm(planOwnPrice));
    const none = renderHook(() => usePlanForm(planNoPrice));
    const older = renderHook(() => usePlanForm(seedPlan));

    expect(own.result.current.state.deepResearchOveragePriceUsd).toBe('2.5');
    expect(none.result.current.state.deepResearchOveragePriceUsd).toBe('');
    expect(older.result.current.state.deepResearchOveragePriceUsd).toBe('');
  });

  it('sends the typed price as micro-USD, and null to go back to the global price', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('deepResearchOveragePriceUsd', '2.5');
    });
    expect(result.current.buildUpdateRequest()?.deepResearchOveragePriceMicroUsd).toBe(2_500_000);
    act(() => {
      result.current.setField('deepResearchOveragePriceUsd', '');
    });
    expect(result.current.buildUpdateRequest()?.deepResearchOveragePriceMicroUsd).toBeNull();
  });

  it('keeps the form open and names the field when the price is out of range', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('deepResearchOveragePriceUsd', '0.01');
    });
    act(() => {
      expect(result.current.buildUpdateRequest()).toBeNull();
    });
    expect(result.current.fieldErrors.deepResearchOveragePriceMicroUsd).toBe(
      'deepResearchPlan.admin.priceInvalid',
    );
  });

  it('maps null numeric fields to empty strings when seeding', () => {
    const sparse = {
      ...seedPlan,
      monthlyTokenQuota: null,
      monthlyProviderCostCeilingMicroUsd: null,
      paygCreditPercentBps: 3000,
      maxChatsPerDay: null,
    } satisfies PlanView;
    const { result } = renderHook(() => usePlanForm(sparse));
    expect(result.current.state.monthlyTokenQuota).toBe('');
    expect(result.current.state.maxChatsPerDay).toBe('');
  });

  it('setField updates a value and clears its existing field error', () => {
    const { result } = renderHook(() => usePlanForm(null));
    // Force a validation error first.
    act(() => {
      result.current.buildCreateRequest();
    });
    expect(result.current.fieldErrors.name).toBeDefined();
    act(() => {
      result.current.setField('name', 'starter');
    });
    expect(result.current.state.name).toBe('starter');
    expect(result.current.fieldErrors.name).toBeUndefined();
  });

  it('buildCreateRequest returns a payload for valid input', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Starter');
      result.current.setField('slug', 'starter');
      result.current.setField('weeklyTokenQuota', '20000');
    });
    const payload = result.current.buildCreateRequest();
    expect(payload).not.toBeNull();
    expect(payload?.name).toBe('Starter');
    expect(payload?.slug).toBe('starter');
    expect(payload?.weeklyTokenQuota).toBe(20_000);
    expect(payload).toMatchObject({ isTrial: false, trialDurationDays: null });
  });

  // ADR-122: paid media is opt-in on a new plan, and the video cap starts at
  // the free 60 s — blank would mean unlimited.
  it('creates a plan with paid media off and a 60-second video cap by default', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Custom');
      result.current.setField('slug', 'custom');
    });

    expect(result.current.buildCreateRequest()).toMatchObject({
      allowImageGeneration: false,
      allowHelperVision: false,
      allowTextToSpeech: false,
      maxVideoSeconds: 60,
    });
  });

  it('sends the monthly cost ceiling, keeps 0, and sends a blank one as null', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    const sent = (typed: string): number | null | undefined => {
      act(() => {
        result.current.setField('monthlyProviderCostCeilingMicroUsd', typed);
      });
      return result.current.buildUpdateRequest()?.monthlyProviderCostCeilingMicroUsd;
    };

    expect(sent('300000')).toBe(300_000);
    expect(sent('0')).toBe(0);
    expect(sent('')).toBeNull();
    expect(sent('-1')).toBeUndefined();
  });

  it('neither shows nor sends the limit share while auth does not send the field', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));

    expect(result.current.state.creditSharePercent).toBe('30');
    expect(result.current.state.costLimitSharePercent).toBeNull();
    expect(result.current.buildUpdateRequest()).not.toHaveProperty('costLimitPercentBps');
  });

  it('sends the typed shares as basis points, and a blank limit share as null', () => {
    const plan = { ...seedPlan, costLimitPercentBps: null } satisfies PlanView;
    const { result } = renderHook(() => usePlanForm(plan));
    expect(result.current.state.costLimitSharePercent).toBe('');
    expect(result.current.buildUpdateRequest()?.costLimitPercentBps).toBeNull();

    act(() => {
      result.current.setField('creditSharePercent', '40');
      result.current.setField('costLimitSharePercent', '20');
    });

    expect(result.current.buildUpdateRequest()).toMatchObject({
      paygCreditPercentBps: 4000,
      costLimitPercentBps: 2000,
    });
  });

  it('refuses shares that add up to more than the price, and clears the error on edit', () => {
    const plan = { ...seedPlan, costLimitPercentBps: 2000 } satisfies PlanView;
    const { result } = renderHook(() => usePlanForm(plan));
    act(() => {
      result.current.setField('creditSharePercent', '90');
    });
    act(() => {
      expect(result.current.buildUpdateRequest()).toBeNull();
    });
    expect(result.current.fieldErrors.costLimitPercentBps).toBe('adminPlans.form.shareSumInvalid');

    act(() => {
      result.current.setField('costLimitSharePercent', '101');
    });
    expect(result.current.fieldErrors.costLimitPercentBps).toBeUndefined();
    act(() => {
      expect(result.current.buildUpdateRequest()).toBeNull();
    });
    expect(result.current.fieldErrors.costLimitPercentBps).toBe('adminPlans.form.shareInvalid');
  });

  it('sends a blank video cap as null (unlimited) and keeps 0 as disabled', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('maxVideoSeconds', '');
    });
    expect(result.current.buildUpdateRequest()?.maxVideoSeconds).toBeNull();

    act(() => {
      result.current.setField('maxVideoSeconds', '0');
    });
    expect(result.current.buildUpdateRequest()?.maxVideoSeconds).toBe(0);
  });

  it('round-trips the media gates from a seeded plan', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));

    expect(result.current.state.maxVideoSeconds).toBe('600');
    expect(result.current.buildUpdateRequest()).toMatchObject({
      allowImageGeneration: true,
      allowHelperVision: true,
      allowTextToSpeech: true,
      maxVideoSeconds: 600,
    });
  });

  // Plugins are ON for every plan, Free included, and a new plan starts with the Free
  // caps (5 installs, 0 own servers). Blank would mean unlimited.
  it('creates a plan with plugins on and the Free caps by default', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Custom');
      result.current.setField('slug', 'custom');
    });

    expect(result.current.buildCreateRequest()).toMatchObject({
      allowPlugins: true,
      maxInstalledPlugins: 5,
      maxUserMcpServers: 0,
    });
  });

  it('sends a blank plugin cap as null (unlimited) and keeps 0 as disabled', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('maxInstalledPlugins', '');
      result.current.setField('maxUserMcpServers', '');
    });
    expect(result.current.buildUpdateRequest()).toMatchObject({
      maxInstalledPlugins: null,
      maxUserMcpServers: null,
    });

    act(() => {
      result.current.setField('maxInstalledPlugins', '0');
      result.current.setField('maxUserMcpServers', '0');
    });
    expect(result.current.buildUpdateRequest()).toMatchObject({
      maxInstalledPlugins: 0,
      maxUserMcpServers: 0,
    });
  });

  it('round-trips the plugins gate and caps from a seeded plan', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));

    expect(result.current.state.maxInstalledPlugins).toBe('50');
    expect(result.current.state.maxUserMcpServers).toBe('10');
    expect(result.current.state.maxPluginCallsPerDay).toBe('300');
    expect(result.current.buildUpdateRequest()).toMatchObject({
      allowPlugins: true,
      maxInstalledPlugins: 50,
      maxUserMcpServers: 10,
      maxPluginCallsPerDay: 300,
    });
  });

  it('starts a new plan on the Free daily plugin-call allowance, never blank', () => {
    const { result } = renderHook(() => usePlanForm(null));
    expect(result.current.state.maxPluginCallsPerDay).toBe('25');
    act(() => {
      result.current.setField('name', 'Custom');
      result.current.setField('slug', 'custom');
    });
    expect(result.current.buildCreateRequest()).toMatchObject({ maxPluginCallsPerDay: 25 });
  });

  it('sends a blank daily plugin-call cap as null (unlimited) and keeps 0 as disabled', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('maxPluginCallsPerDay', '');
    });
    expect(result.current.buildUpdateRequest()).toMatchObject({ maxPluginCallsPerDay: null });
    act(() => {
      result.current.setField('maxPluginCallsPerDay', '0');
    });
    expect(result.current.buildUpdateRequest()).toMatchObject({ maxPluginCallsPerDay: 0 });
  });

  it('reads an absent daily plugin-call cap from an older auth-service as unlimited (blank)', () => {
    const older = { ...seedPlan, maxPluginCallsPerDay: undefined };
    const { result } = renderHook(() => usePlanForm(older));
    expect(result.current.state.maxPluginCallsPerDay).toBe('');
  });

  it('lets an administrator switch the module off for a plan', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('allowPlugins', false);
    });

    expect(result.current.buildUpdateRequest()).toMatchObject({ allowPlugins: false });
  });

  it('rejects a negative plugin cap with a field error', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('maxInstalledPlugins', '-1');
    });

    expect(result.current.buildUpdateRequest()).toBeNull();
  });

  it('serializes an enabled trial with the 30-day default length', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Trial');
      result.current.setField('slug', 'trial');
      result.current.setField('isTrial', true);
    });

    expect(result.current.buildCreateRequest()).toMatchObject({
      isTrial: true,
      trialDurationDays: 30,
    });
  });

  it.each(['14', '90', '365', '3650'])('serializes a %s-day trial', (days) => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Trial');
      result.current.setField('slug', 'trial');
      result.current.setField('isTrial', true);
      result.current.setField('trialDurationDays', days);
    });

    expect(result.current.buildCreateRequest()).toMatchObject({
      isTrial: true,
      trialDurationDays: Number(days),
    });
  });

  it.each(['0', '3651', '', '12.5', 'abc'])(
    'rejects a trial length of "%s" with a translation key',
    (days) => {
      const { result } = renderHook(() => usePlanForm(null));
      act(() => {
        result.current.setField('name', 'Trial');
        result.current.setField('slug', 'trial');
        result.current.setField('isTrial', true);
        result.current.setField('trialDurationDays', days);
      });
      let payload: ReturnType<typeof result.current.buildCreateRequest> = null;
      act(() => {
        payload = result.current.buildCreateRequest();
      });
      expect(payload).toBeNull();
      expect(result.current.fieldErrors.trialDurationDays).toBe('adminPlans.form.trialDaysInvalid');
    },
  );

  it('loads the stored length of an existing trial plan and sends no length for a non-trial', () => {
    const ninetyDayPlan = { ...seedPlan, trialDurationDays: 90 };
    const { result } = renderHook(() => usePlanForm(ninetyDayPlan));
    expect(result.current.state.trialDurationDays).toBe('90');
    act(() => {
      result.current.setField('isTrial', false);
    });
    expect(result.current.buildUpdateRequest()).toMatchObject({
      isTrial: false,
      trialDurationDays: null,
    });
  });

  it('buildCreateRequest returns null and collects field errors for invalid input', () => {
    const { result } = renderHook(() => usePlanForm(null));
    let payload: ReturnType<typeof result.current.buildCreateRequest> = null;
    act(() => {
      payload = result.current.buildCreateRequest();
    });
    expect(payload).toBeNull();
    expect(result.current.fieldErrors.name).toBeDefined();
  });

  it('buildUpdateRequest returns a payload from a seeded plan', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    const payload = result.current.buildUpdateRequest();
    expect(payload).not.toBeNull();
    expect(payload?.name).toBe('Pro');
  });

  it('buildUpdateRequest returns null and collects errors for invalid input', () => {
    const { result } = renderHook(() => usePlanForm(seedPlan));
    act(() => {
      result.current.setField('name', '');
    });
    let payload: ReturnType<typeof result.current.buildUpdateRequest> = null;
    act(() => {
      payload = result.current.buildUpdateRequest();
    });
    expect(payload).toBeNull();
    expect(result.current.fieldErrors.name).toBeDefined();
  });

  it('omits the optional description when blank in the built payload', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Starter');
      result.current.setField('slug', 'starter');
      result.current.setField('description', '');
    });
    const payload = result.current.buildCreateRequest();
    expect(payload?.description).toBeUndefined();
  });
});

describe('usePlanForm Deep research money cap', () => {
  it('sends dollars as integer micro-USD and blank as null', () => {
    const { result } = renderHook(() => usePlanForm(null));
    act(() => {
      result.current.setField('name', 'Pro');
      result.current.setField('slug', 'pro');
      result.current.setField('deepResearchMaxCostPerJob', '2.5');
    });
    expect(result.current.buildCreateRequest()).toMatchObject({
      deepResearchMaxCostMicroUsdPerJob: 2_500_000,
    });
    act(() => {
      result.current.setField('deepResearchMaxCostPerJob', '');
    });
    expect(result.current.buildCreateRequest()).toMatchObject({
      deepResearchMaxCostMicroUsdPerJob: null,
    });
  });

  it("shows a plan's stored cap in dollars when editing", () => {
    const plan = { ...(seedPlan as PlanView), deepResearchMaxCostMicroUsdPerJob: 1_500_000 };
    const { result } = renderHook(() => usePlanForm(plan));
    expect(result.current.state.deepResearchMaxCostPerJob).toBe('1.5');
  });
});
