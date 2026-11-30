import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { vi } from 'vitest';

import { AccessControlService } from '../access-control.service';

// Routing prices a `local-ollama` pick as the catalog's OLLAMA row and keeps it on a cost-class
// plan. Under the name `local-ollama` routing has no price at all, so chat's check of an agent
// run's routed pick has to ask under the same name routing used.

const getEntitlements = vi.fn();
const getCostClass = vi.fn();

vi.mock('../../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return { getCostClass: (...args: unknown[]) => getCostClass(...args) };
  }),
}));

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

const costClassPlan = (classes: ModelCostClass[]): Record<string, unknown> => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  plan: { id: 'p1', slug: 'pro', name: 'Pro', featureGates: {} },
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: classes,
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 50_000, used: 0, remaining: 50_000, unlimited: false },
});

describe('AccessControlService.assertRoutedAgentModel on a cost-class plan', () => {
  let service: AccessControlService;

  beforeEach(() => {
    vi.clearAllMocks();
    // As routing answers: only the catalog name has a price for a local model.
    getCostClass.mockImplementation(async (provider: string) =>
      provider === 'OLLAMA' ? ModelCostClass.FREE : null,
    );
    service = new AccessControlService({} as unknown as PaygMeter);
  });

  it('admits a local-ollama pick priced as OLLAMA', async () => {
    getEntitlements.mockResolvedValue(costClassPlan([ModelCostClass.FREE]));

    await expect(
      service.assertRoutedAgentModel('u1', 'local-ollama', 'qwen3:1.7b'),
    ).resolves.toBeUndefined();
    expect(getCostClass).toHaveBeenCalledWith('OLLAMA', 'qwen3:1.7b');
  });

  it('still refuses it when the plan does not allow the local class', async () => {
    getEntitlements.mockResolvedValue(costClassPlan([ModelCostClass.STANDARD]));

    await expect(
      service.assertRoutedAgentModel('u1', 'local-ollama', 'qwen3:1.7b'),
    ).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
  });

  it('prices a connector pick under its own name', async () => {
    getEntitlements.mockResolvedValue(costClassPlan([ModelCostClass.FREE]));

    await expect(
      service.assertRoutedAgentModel('u1', 'GEMINI', 'gemini-2.5-pro'),
    ).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    expect(getCostClass).toHaveBeenCalledWith('GEMINI', 'gemini-2.5-pro');
  });
});
