import { vi } from 'vitest';
import { PlanFeatureKey } from '../../../../generated/prisma';
import { UsageViewService } from '../usage-view.service';

const DEEP_RESEARCH_ALLOWANCE = {
  usageRow: vi.fn().mockResolvedValue({
    feature: PlanFeatureKey.DEEP_RESEARCH,
    allowed: true,
    limit: 5,
    used: 2,
    remaining: 3,
    window: 'MONTH',
  }),
};

const SWITCH_ON = {
  isEnabled: vi.fn().mockResolvedValue(true),
  get: vi.fn().mockResolvedValue(null),
};
const SWITCH_OFF = {
  isEnabled: vi.fn().mockResolvedValue(false),
  get: vi.fn().mockResolvedValue(null),
};

describe('UsageViewService', () => {
  beforeEach(() => {
    vi.useFakeTimers().setSystemTime(new Date('2026-08-01T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports finalized durable token totals for the current UTC day, week and month', async () => {
    const ledger = {
      sumTotalTokens: vi
        .fn()
        .mockResolvedValueOnce(125)
        .mockResolvedValueOnce(900)
        .mockResolvedValueOnce(2400),
      sumRefundedTokens: vi
        .fn()
        .mockResolvedValueOnce(40)
        .mockResolvedValueOnce(40)
        .mockResolvedValueOnce(40),
    };
    const users = {
      findUserById: vi.fn().mockResolvedValue({ role: 'USER', activePlanId: 'plan-1' }),
    };
    const plans = {
      findEffectiveForUser: vi.fn().mockResolvedValue({
        id: 'plan-1',
        dailyTokenQuota: 1000,
        weeklyTokenQuota: 5000,
        monthlyTokenQuota: 20_000,
      }),
      findDefault: vi.fn(),
    };
    const features = {
      evaluate: vi.fn().mockResolvedValue({
        feature: PlanFeatureKey.WEB_SEARCH,
        allowed: true,
        limit: null,
        used: 0,
        remaining: null,
        window: null,
      }),
      evaluateObserved: vi.fn(),
    };
    const service = new UsageViewService(
      ledger as never,
      users as never,
      plans as never,
      features as never,
      {
        snapshot: vi.fn().mockResolvedValue({ feature: PlanFeatureKey.THREAD_GENERATION }),
      } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_ON as never,
    );

    const result = await service.getForUser('user-1');

    expect(ledger.sumTotalTokens).toHaveBeenNthCalledWith(1, {
      userId: 'user-1',
      fromDate: '2026-08-01',
      throughDate: '2026-08-01',
    });
    expect(ledger.sumTotalTokens).toHaveBeenNthCalledWith(2, {
      userId: 'user-1',
      fromDate: '2026-07-27',
      throughDate: '2026-08-01',
    });
    expect(ledger.sumTotalTokens).toHaveBeenNthCalledWith(3, {
      userId: 'user-1',
      fromDate: '2026-08-01',
      throughDate: '2026-08-01',
    });
    expect(result.day).toMatchObject({ used: 125, remaining: 875, refunded: 40 });
    expect(result.week).toMatchObject({ used: 900, remaining: 4100 });
    expect(result.month).toMatchObject({ used: 2400, remaining: 17_600 });
  });

  it('shows durable observed operation counts for a user without a plan', async () => {
    const ledger = {
      sumTotalTokens: vi.fn().mockResolvedValue(0),
      sumRefundedTokens: vi.fn().mockResolvedValue(0),
    };
    const users = {
      findUserById: vi.fn().mockResolvedValue({ role: 'USER', activePlanId: null }),
    };
    const plans = { findEffectiveForUser: vi.fn(), findDefault: vi.fn() };
    const features = {
      evaluate: vi.fn(),
      evaluateObserved: vi.fn(({ feature }) => ({
        feature,
        allowed: true,
        limit: null,
        used: feature === PlanFeatureKey.WEB_SEARCH ? 23 : 0,
        remaining: null,
        window: null,
      })),
    };
    const service = new UsageViewService(
      ledger as never,
      users as never,
      plans as never,
      features as never,
      {
        snapshot: vi.fn().mockResolvedValue({ feature: PlanFeatureKey.THREAD_GENERATION }),
      } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_ON as never,
    );

    const result = await service.getForUser('user-1');

    expect(result.features).toContainEqual(
      expect.objectContaining({ feature: PlanFeatureKey.WEB_SEARCH, used: 23, limit: null }),
    );
    expect(features.evaluate).not.toHaveBeenCalled();
  });

  it('does not expose an assigned commercial-plan limit in the admin usage view', async () => {
    const ledger = {
      sumTotalTokens: vi.fn().mockResolvedValue(321),
      sumRefundedTokens: vi.fn().mockResolvedValue(0),
    };
    const users = {
      findUserById: vi.fn().mockResolvedValue({ role: 'ADMIN', activePlanId: 'plan-team' }),
    };
    const plans = { findEffectiveForUser: vi.fn(), findDefault: vi.fn() };
    const features = {
      evaluate: vi.fn(),
      evaluateObserved: vi.fn(({ feature }) => ({
        feature,
        allowed: true,
        limit: null,
        used: 0,
        remaining: null,
        window: null,
      })),
    };
    const service = new UsageViewService(
      ledger as never,
      users as never,
      plans as never,
      features as never,
      {
        snapshot: vi.fn().mockResolvedValue({ feature: PlanFeatureKey.THREAD_GENERATION }),
      } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_ON as never,
    );

    const result = await service.getForUser('admin-1');

    expect(result.day).toMatchObject({ used: 321, limit: null, remaining: null });
    expect(result.week).toMatchObject({ used: 321, limit: null, remaining: null });
    expect(result.month).toMatchObject({ used: 321, limit: null, remaining: null });
    expect(plans.findEffectiveForUser).not.toHaveBeenCalled();
    expect(features.evaluate).not.toHaveBeenCalled();
  });
});

describe('UsageViewService Thread allowance row', () => {
  const plan = { id: 'p', maxThreadGenerationsPerMonth: 5, maxThreadGenerationsLifetime: null };
  const allowanceRow = {
    feature: PlanFeatureKey.THREAD_GENERATION,
    allowed: true,
    limit: 5,
    used: 1,
    remaining: 4,
    window: 'MONTH',
  };

  it('shows the allowance as it is, whatever the research, judge and critic rules have left', async () => {
    const evaluate = vi.fn(({ feature }: { feature: string }) =>
      Promise.resolve({ feature, allowed: false, limit: 0, used: 0, remaining: 0, window: null }),
    );
    const snapshot = vi.fn().mockResolvedValue(allowanceRow);
    const service = new UsageViewService(
      {
        sumTotalTokens: vi.fn().mockResolvedValue(0),
        sumRefundedTokens: vi.fn().mockResolvedValue(0),
      } as never,
      { findUserById: vi.fn().mockResolvedValue({ role: 'USER', activePlanId: 'p' }) } as never,
      { findEffectiveForUser: vi.fn().mockResolvedValue(plan) } as never,
      { evaluate } as never,
      { snapshot } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_ON as never,
    );

    const view = await service.getForUser('u1');

    expect(view.features.find((row) => row.feature === 'THREAD_GENERATION')).toEqual(allowanceRow);
    expect(snapshot).toHaveBeenCalledWith('u1', plan);
    expect(evaluate.mock.calls.map(([input]) => input.feature)).not.toContain('THREAD_GENERATION');
  });

  it('takes the Deep research row from its own allowance, for a user and for an administrator', async () => {
    const evaluate = vi.fn().mockResolvedValue({ feature: PlanFeatureKey.WEB_SEARCH });
    const evaluateObserved = vi.fn().mockResolvedValue({ feature: PlanFeatureKey.WEB_SEARCH });
    const service = new UsageViewService(
      {
        sumTotalTokens: vi.fn().mockResolvedValue(0),
        sumRefundedTokens: vi.fn().mockResolvedValue(0),
      } as never,
      { findUserById: vi.fn().mockResolvedValue({ role: 'ADMIN', activePlanId: null }) } as never,
      { findEffectiveForUser: vi.fn() } as never,
      { evaluate, evaluateObserved } as never,
      { snapshot: vi.fn() } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_ON as never,
    );

    const view = await service.getForUser('u1');

    const row = view.features.find((f) => f.feature === PlanFeatureKey.DEEP_RESEARCH);
    expect(row).toMatchObject({ limit: 5, used: 2, remaining: 3 });
    expect(DEEP_RESEARCH_ALLOWANCE.usageRow).toHaveBeenCalledWith('u1');
    // The generic feature policy never sees it: an unruled feature there would read as unlimited.
    expect(evaluateObserved).not.toHaveBeenCalledWith({
      userId: 'u1',
      feature: PlanFeatureKey.DEEP_RESEARCH,
    });
  });

  // The release before this one knows the value but hides it, so a filter left behind by a merge must fail here.
  it('shows both daily file counts: written by AI and made without it', async () => {
    const evaluateObserved = vi.fn(({ feature }) => Promise.resolve({ feature }));
    const service = new UsageViewService(
      {
        sumTotalTokens: vi.fn().mockResolvedValue(0),
        sumRefundedTokens: vi.fn().mockResolvedValue(0),
      } as never,
      { findUserById: vi.fn().mockResolvedValue({ role: 'ADMIN', activePlanId: null }) } as never,
      { findEffectiveForUser: vi.fn() } as never,
      { evaluate: vi.fn(), evaluateObserved } as never,
      { snapshot: vi.fn() } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_ON as never,
    );

    const view = await service.getForUser('u1');

    expect(view.features.map(({ feature }) => feature)).toEqual(
      expect.arrayContaining([PlanFeatureKey.FILE_GENERATION, PlanFeatureKey.FILE_TRANSFORM]),
    );
  });

  it('has no Deep research row while the feature is not public, and does not even read its allowance', async () => {
    DEEP_RESEARCH_ALLOWANCE.usageRow.mockClear();
    const service = new UsageViewService(
      {
        sumTotalTokens: vi.fn().mockResolvedValue(0),
        sumRefundedTokens: vi.fn().mockResolvedValue(0),
      } as never,
      { findUserById: vi.fn().mockResolvedValue({ role: 'ADMIN', activePlanId: null }) } as never,
      { findEffectiveForUser: vi.fn() } as never,
      { evaluate: vi.fn(), evaluateObserved: vi.fn().mockResolvedValue({ feature: 'X' }) } as never,
      { snapshot: vi.fn() } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_OFF as never,
    );

    const view = await service.getForUser('u1');

    expect(view.features.some((f) => f.feature === PlanFeatureKey.DEEP_RESEARCH)).toBe(false);
    expect(DEEP_RESEARCH_ALLOWANCE.usageRow).not.toHaveBeenCalled();
    expect(SWITCH_OFF.isEnabled).toHaveBeenCalledWith('deep_research.public', false);
  });
});

describe('UsageViewService plan switches', () => {
  const rows = async (gates: object, rule: object) => {
    const service = new UsageViewService(
      {
        sumTotalTokens: vi.fn().mockResolvedValue(0),
        sumRefundedTokens: vi.fn().mockResolvedValue(0),
      } as never,
      { findUserById: vi.fn().mockResolvedValue({ role: 'USER', activePlanId: 'p' }) } as never,
      { findEffectiveForUser: vi.fn().mockResolvedValue({ id: 'p', ...gates }) } as never,
      { evaluate: vi.fn(({ feature }) => Promise.resolve({ feature, ...rule })) } as never,
      { snapshot: vi.fn().mockResolvedValue({ feature: 'THREAD_GENERATION' }) } as never,
      DEEP_RESEARCH_ALLOWANCE as never,
      SWITCH_OFF as never,
    );
    return new Map((await service.getForUser('u1')).features.map((row) => [row.feature, row]));
  };
  const limited = { allowed: true, limit: 10, used: 0, remaining: 10, window: 'MONTH' };
  const disabled = { allowed: false, limit: null, used: 0, remaining: null, window: null };

  it('shows a feature the plan switch shuts as not included, whatever its rule allows', async () => {
    const view = await rows(
      { allowJudgeMode: false, allowResearchMode: false, allowCriticReview: false },
      limited,
    );
    expect(view.get('JUDGE_MODE')).toEqual({ feature: 'JUDGE_MODE', ...disabled });
    expect(view.get('RESEARCH_MODE')).toEqual({ feature: 'RESEARCH_MODE', ...disabled });
    expect(view.get('CRITIC_REVIEW')).toEqual({ feature: 'CRITIC_REVIEW', ...disabled });
    // Web search has no plan switch: its rule decides.
    expect(view.get('WEB_SEARCH')).toEqual({ feature: 'WEB_SEARCH', ...limited });
  });

  it('shows a feature the plan switch opens as included although its rule is off', async () => {
    const view = await rows({ allowCompareMode: true, allowMemory: true }, disabled);
    expect(view.get('COMPARE_MODE')).toMatchObject({ allowed: true, limit: null });
    expect(view.get('MEMORY')).toMatchObject({ allowed: true, limit: null });
    expect(view.get('WEB_SEARCH')).toMatchObject({ allowed: false });
  });

  it('keeps the count of an open feature, also when it is used up', async () => {
    const usedUp = { allowed: false, limit: 2, used: 2, remaining: 0, window: 'MONTH' };
    const view = await rows({ allowJudgeMode: true }, usedUp);
    expect(view.get('JUDGE_MODE')).toEqual({ feature: 'JUDGE_MODE', ...usedUp });
  });
});
