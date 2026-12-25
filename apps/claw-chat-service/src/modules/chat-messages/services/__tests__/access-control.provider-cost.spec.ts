import type { PaygMeter } from '@claw/shared-entitlements';
import { vi } from 'vitest';

import { AccessControlService } from '../access-control.service';

const getEntitlements = vi.fn();

vi.mock('@claw/shared-entitlements', async () => {
  const actual = await vi.importActual('@claw/shared-entitlements');
  return {
    ...actual,
    EntitlementsAdapter: vi.fn(function () {
      return { getEntitlements: (...args: unknown[]) => getEntitlements(...args) };
    }),
  };
});

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({ AUTH_SERVICE_URL: 'http://auth:4001' }) },
}));

const entitlements = (
  quota: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  ...extra,
  quota: {
    dailyLimit: 20_000,
    used: 0,
    remaining: 20_000,
    unlimited: false,
    adminBypass: false,
    ...quota,
  },
});

const REFUSAL = { code: 'PROVIDER_COST_BUDGET_EXCEEDED', status: 429 };

describe('AccessControlService - plan usage limit (provider cost)', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);

  beforeEach(() => {
    getEntitlements.mockReset();
    getEntitlements.mockResolvedValue(entitlements({ providerCostReached: true }));
  });

  it('refuses the send gate before any model is called', async () => {
    await expect(service.assertCanSendMessage('u1')).rejects.toMatchObject(REFUSAL);
  });

  it('refuses a user who still has their own credit, as a used-up token window does', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({ providerCostReached: true }, { hasPaygCredit: true }),
    );

    await expect(service.assertCanSendMessage('u1')).rejects.toMatchObject(REFUSAL);
  });

  it('never names a cost, an amount or a ceiling in the refusal', async () => {
    const error = await service.assertCanSendMessage('u1').catch((caught: unknown) => caught);

    expect(String((error as Error).message)).not.toMatch(/cost|\$|usd|ceiling|budget|\d/i);
  });

  it('refuses the output ceiling, the agent call and the lab call', async () => {
    const call = { userId: 'u1', promptTokens: 5, requestedMaxOutputTokens: 100 };

    await expect(service.resolveOutputCeiling('u1', 5)).rejects.toMatchObject(REFUSAL);
    await expect(service.admitAgentCall(call)).rejects.toMatchObject(REFUSAL);
    await expect(
      service.admitLabCall({
        ...call,
        target: { provider: 'openai', model: 'm', role: 'compare' },
        helper: true,
      } as unknown as Parameters<AccessControlService['admitLabCall']>[0]),
    ).rejects.toMatchObject(REFUSAL);
  });

  it('allows no extra model call and no Deep research job', async () => {
    await expect(service.hasTokenQuotaRoom('u1', 5)).resolves.toBe(false);
    await expect(service.remainingTokensFor('u1')).rejects.toMatchObject(REFUSAL);
  });

  it('keeps the token code when only a token window is used up', async () => {
    getEntitlements.mockResolvedValue(entitlements({ used: 20_000 }));

    await expect(service.assertCanSendMessage('u1')).rejects.toMatchObject({
      code: 'QUOTA_DAILY_EXCEEDED',
      status: 429,
    });
    await expect(service.remainingTokensFor('u1')).resolves.toBe(0);
  });

  it('passes an account from an older auth-service that sends no field', async () => {
    getEntitlements.mockResolvedValue(entitlements());

    await expect(service.assertCanSendMessage('u1')).resolves.toBeDefined();
  });

  it.each([{ unlimited: true }, { adminBypass: true }])('lets %o through', async (bypass) => {
    getEntitlements.mockResolvedValue(entitlements({ ...bypass, providerCostReached: true }));

    await expect(service.assertCanSendMessage('u1')).resolves.toBeDefined();
    await expect(service.remainingTokensFor('u1')).resolves.toBeNull();
  });
});
