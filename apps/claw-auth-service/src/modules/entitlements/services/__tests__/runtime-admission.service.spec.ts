import { type Mock, vi } from 'vitest';
import { ModelCostClass, Permission, UserRole } from '@claw/shared-types';

import { RuntimeAdmissionService } from '../runtime-admission.service';
import { type EntitlementsService } from '../entitlements.service';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type UserEntitlements } from '../../types/entitlements.types';
import { type ModelRateClient } from '../../../credit/clients/model-rate.client';

// The plan model gate of an agent run. The quota and AUTO rules are in
// runtime-admission.shared-meter.spec.ts, which also keeps the earlier
// production lockout covered ("never refuses an administrator"): admins were
// once denied because the shared day counter was compared with a limit of 0.

function entitlement(overrides: Partial<UserEntitlements>): UserEntitlements {
  return {
    userId: 'u1',
    role: UserRole.USER,
    isAdmin: false,
    // A non-admin only reaches the reserve script once it clears the permission
    // and model gates, so the baseline fixture has to grant both.
    permissions: [Permission.AGENT_USE, Permission.CHAT_USE],
    plan: null,
    modelAccessMode: 'ALLOW_ALL',
    hasPaygCredit: false,
    allowedModels: [],
    allowedProviders: [],
    quota: {
      dailyLimit: 0,
      used: 0,
      remaining: 0,
      windows: [],
      unlimited: false,
      adminBypass: false,
    },
    ...overrides,
  } as UserEntitlements;
}

describe('RuntimeAdmissionService model gate', () => {
  const input = {
    userId: 'u1',
    requestId: 'req-00000001',
    provider: 'OLLAMA',
    model: 'kimi-k2.7-code',
    estimatedTokens: 4_400,
  };
  const evalMock: Mock = vi.fn();
  const entitlementsMock: { getEnforcedForUser: Mock } = { getEnforcedForUser: vi.fn() };

  it('blocks an explicitly allowed premium model for a free cost-class plan', async () => {
    const findRate = vi.fn().mockResolvedValue({ isPriced: true, rates: { costClass: 'PREMIUM' } });
    const service = new RuntimeAdmissionService(
      entitlementsMock as unknown as EntitlementsService,
      { getClient: () => ({ eval: evalMock }) } as unknown as RedisService,
      { findRate } as unknown as ModelRateClient,
    );
    entitlementsMock.getEnforcedForUser.mockResolvedValue(
      entitlement({
        modelAccessMode: 'ALLOW_COST_CLASSES',
        allowedCostClasses: [ModelCostClass.FREE, ModelCostClass.CHEAP, ModelCostClass.STANDARD],
        allowedModels: [
          {
            provider: input.provider,
            model: input.model,
            isAllowed: true,
            allowAsPrimary: true,
            allowAsFallback: true,
            allowAsJudge: true,
            allowInCompare: true,
            dailyTokenLimitOverride: null,
          },
        ],
      }),
    );

    await expect(service.reserve(input)).rejects.toMatchObject({ code: 'RUNTIME_MODEL_DENIED' });
    expect(findRate).toHaveBeenCalledWith(input.provider, input.model);
    expect(evalMock).not.toHaveBeenCalled();
  });
});
