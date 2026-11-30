import { vi } from 'vitest';
import { PlanFeatureKey } from '../../../../generated/prisma';
import { UsageViewService } from '../usage-view.service';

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
    expect(result.day).toMatchObject({ used: 125, remaining: 875 });
    expect(result.week).toMatchObject({ used: 900, remaining: 4100 });
    expect(result.month).toMatchObject({ used: 2400, remaining: 17_600 });
  });

  it('shows durable observed operation counts for a user without a plan', async () => {
    const ledger = { sumTotalTokens: vi.fn().mockResolvedValue(0) };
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
    );

    const result = await service.getForUser('user-1');

    expect(result.features).toContainEqual(
      expect.objectContaining({ feature: PlanFeatureKey.WEB_SEARCH, used: 23, limit: null }),
    );
    expect(features.evaluate).not.toHaveBeenCalled();
  });

  it('does not expose an assigned commercial-plan limit in the admin usage view', async () => {
    const ledger = { sumTotalTokens: vi.fn().mockResolvedValue(321) };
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
      { sumTotalTokens: vi.fn().mockResolvedValue(0) } as never,
      { findUserById: vi.fn().mockResolvedValue({ role: 'USER', activePlanId: 'p' }) } as never,
      { findEffectiveForUser: vi.fn().mockResolvedValue(plan) } as never,
      { evaluate } as never,
      { snapshot } as never,
    );

    const view = await service.getForUser('u1');

    expect(view.features.find((row) => row.feature === 'THREAD_GENERATION')).toEqual(allowanceRow);
    expect(snapshot).toHaveBeenCalledWith('u1', plan);
    expect(evaluate.mock.calls.map(([input]) => input.feature)).not.toContain('THREAD_GENERATION');
  });
});
