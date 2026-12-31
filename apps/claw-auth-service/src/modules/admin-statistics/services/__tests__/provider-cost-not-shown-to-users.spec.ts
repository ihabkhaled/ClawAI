import { vi } from 'vitest';

import { MeEntitlementsController } from '../../../entitlements/controllers/me-entitlements.controller';
import { EntitlementsService } from '../../../entitlements/services/entitlements.service';
import { UsageViewService } from '../../../entitlements/services/usage-view.service';
import { QuotaService } from '../../../quota/services/quota.service';

const CEILING = 987_654_321n;
const SPENT = 123_456_789n;

// The ceiling is a margin control: a normal user may learn that it is reached, never either figure.
describe('provider cost figures never reach a normal user', () => {
  const users = {
    findUserById: vi.fn().mockResolvedValue({ id: 'u1', role: 'USER', activePlanId: 'p1' }),
  };
  const plan = {
    id: 'p1',
    name: 'Pro',
    slug: 'pro',
    modelAccess: [],
    allowedCostClasses: [],
    dailyTokenQuota: 100,
    weeklyTokenQuota: null,
    monthlyTokenQuota: null,
    monthlyProviderCostCeilingMicroUsd: CEILING,
  };
  const plans = {
    findEffectiveForUser: vi.fn().mockResolvedValue(plan),
    findDefault: vi.fn().mockResolvedValue(null),
    findActiveTrialState: vi.fn().mockResolvedValue(null),
  };
  const sumPlatformCostMicroUsd = vi.fn().mockResolvedValue(SPENT);
  // The real money gate over a fake ledger.
  const quota = Object.assign(Object.create(QuotaService.prototype) as QuotaService, {
    weightedUsage: { sumPlatformCostMicroUsd },
    getSnapshot: vi.fn().mockResolvedValue({ dailyLimit: 100, used: 0, remaining: 100 }),
  });

  const controller = new MeEntitlementsController(
    new EntitlementsService(
      users as never,
      { resolvePermissionsForUser: vi.fn().mockResolvedValue([]) } as never,
      plans as never,
      quota,
      { getBalances: vi.fn() } as never,
      {
        isEnabled: vi.fn().mockResolvedValue(false),
        get: vi.fn().mockResolvedValue(null),
      } as never,
      { get: vi.fn() } as never,
      { accessFor: () => Promise.resolve({ hiddenModels: [], creditUnlockedModels: [] }) } as never,
    ),
    new UsageViewService(
      {
        sumTotalTokens: vi.fn().mockResolvedValue(0),
        sumRefundedTokens: vi.fn().mockResolvedValue(0),
      } as never,
      users as never,
      plans as never,
      {
        evaluate: vi.fn().mockResolvedValue({}),
        evaluateObserved: vi.fn().mockResolvedValue({}),
      } as never,
      { snapshot: vi.fn().mockResolvedValue({}) } as never,
      { usageRow: vi.fn().mockResolvedValue({}) } as never,
      {
        isEnabled: vi.fn().mockResolvedValue(false),
        get: vi.fn().mockResolvedValue(null),
      } as never,
    ),
    { forUser: vi.fn().mockResolvedValue(null) } as never,
  );
  const user = { id: 'u1' } as never;
  const asJson = (value: unknown): string =>
    JSON.stringify(value, (_key, field: unknown) =>
      typeof field === 'bigint' ? field.toString() : field,
    );

  it.each([
    ['GET auth/me/entitlements', () => controller.getMyEntitlements(user)],
    ['GET auth/me/usage', () => controller.getMyUsage(user)],
  ])('%s carries neither number', async (_route, call) => {
    const body = asJson(await call());

    expect(body).not.toContain(CEILING.toString());
    expect(body).not.toContain(SPENT.toString());
    expect(body).not.toMatch(/ceilingMicroUsd|spentMicroUsd|monthlyProviderCostCeiling/);
  });
});
