import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { vi } from 'vitest';

import { MediaCapabilityState } from '../../../../common/enums/media-capability-state.enum';
import { AccessControlService } from '../access-control.service';

const getEntitlements = vi.fn();
const isExposed = vi.fn();
const getCostClass = vi.fn();
const hasPublishedPrice = vi.fn();
const resolveCapabilities = vi.fn();

vi.mock('../../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return {
      isExposed: (...args: unknown[]) => isExposed(...args),
      getCostClass: (...args: unknown[]) => getCostClass(...args),
      hasPublishedPrice: (...args: unknown[]) => hasPublishedPrice(...args),
    };
  }),
}));

vi.mock('../../clients/model-capability.client', () => ({
  ModelCapabilityClient: vi.fn(function () {
    return { resolve: (...args: unknown[]) => resolveCapabilities(...args) };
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

const entitlements = (overrides: Record<string, unknown> = {}) => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  plan: { id: 'p1', slug: 'pro', name: 'Pro', featureGates: {} },
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: [ModelCostClass.STANDARD],
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 50000, used: 0, remaining: 50000, unlimited: false },
  ...overrides,
});

const PICK = { provider: 'OPENAI', model: 'gpt-5', promptTokens: 100, hasImages: true };

describe('AccessControlService.assertCanUseHighlightPick', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);
  const run = (pick = PICK): Promise<void> => service.assertCanUseHighlightPick('u1', pick);

  beforeEach(() => {
    vi.clearAllMocks();
    getEntitlements.mockResolvedValue(entitlements());
    isExposed.mockResolvedValue(true);
    getCostClass.mockResolvedValue(ModelCostClass.STANDARD);
    hasPublishedPrice.mockResolvedValue(true);
    resolveCapabilities.mockResolvedValue({ vision: MediaCapabilityState.SUPPORTED });
  });

  it('passes a pick the plan allows, priced and able to see', async () => {
    await expect(run()).resolves.toBeUndefined();
  });

  it('refuses a cost class outside the plan', async () => {
    getCostClass.mockResolvedValue(ModelCostClass.PREMIUM);

    await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
  });

  it('refuses a model the plan allows alone but not side by side', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({
        allowedModels: [
          {
            provider: 'OPENAI',
            model: 'gpt-5',
            isAllowed: true,
            allowAsPrimary: true,
            allowInCompare: false,
          },
        ],
      }),
    );

    await expect(run()).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_ALLOWED' });
  });

  it('refuses a model with no published price of its own, even on an allow-all plan', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({ modelAccessMode: PlanModelAccessMode.ALLOW_ALL }),
    );
    hasPublishedPrice.mockResolvedValue(false);

    await expect(run()).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_PRICED' });
  });

  it('refuses images for a model known to be blind, with 422', async () => {
    resolveCapabilities.mockResolvedValue({ vision: MediaCapabilityState.UNSUPPORTED });

    await expect(run()).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_VISION', status: 422 });
    await expect(run({ ...PICK, hasImages: false })).resolves.toBeUndefined();
  });

  it('refuses an unexposed model and a media generator', async () => {
    isExposed.mockResolvedValue(false);
    await expect(run()).rejects.toMatchObject({ code: 'MODEL_NOT_EXPOSED' });

    await expect(run({ ...PICK, provider: 'IMAGE_GEMINI' })).rejects.toMatchObject({
      code: 'HIGHLIGHT_MODEL_NOT_ALLOWED',
    });
  });
});

describe('AccessControlService.assertCanUsePlatformHighlightPick', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);
  const run = (pick = PICK): Promise<void> => service.assertCanUsePlatformHighlightPick('u1', pick);

  beforeEach(() => {
    vi.clearAllMocks();
    getEntitlements.mockResolvedValue(entitlements());
    isExposed.mockResolvedValue(true);
    getCostClass.mockResolvedValue(ModelCostClass.STANDARD);
    hasPublishedPrice.mockResolvedValue(true);
    resolveCapabilities.mockResolvedValue({ vision: MediaCapabilityState.SUPPORTED });
  });

  it('passes for a user with no token quota left: the platform pays', async () => {
    getEntitlements.mockResolvedValue(
      entitlements({ quota: { dailyLimit: 100, used: 100, remaining: 0, unlimited: false } }),
    );

    await expect(run()).resolves.toBeUndefined();
    await expect(service.assertCanUseHighlightPick('u1', PICK)).rejects.toMatchObject({
      status: 429,
    });
  });

  it.each([
    ['a cost class outside the plan', () => getCostClass.mockResolvedValue(ModelCostClass.PREMIUM)],
    ['an unexposed model', () => isExposed.mockResolvedValue(false)],
  ])('answers HIGHLIGHT_MODEL_NOT_ALLOWED for %s', async (_label, arrange) => {
    arrange();

    await expect(run()).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_ALLOWED', status: 403 });
  });

  it('keeps the price and vision refusals and refuses media generators', async () => {
    hasPublishedPrice.mockResolvedValue(false);
    await expect(run()).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_PRICED', status: 403 });
    hasPublishedPrice.mockResolvedValue(true);
    resolveCapabilities.mockResolvedValue({ vision: MediaCapabilityState.UNSUPPORTED });
    await expect(run()).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_VISION', status: 422 });
    await expect(run({ ...PICK, provider: 'VIDEO_GEMINI' })).rejects.toMatchObject({
      code: 'HIGHLIGHT_MODEL_NOT_ALLOWED',
    });
  });

  it('fails closed when entitlements cannot be read', async () => {
    getEntitlements.mockRejectedValue(new Error('auth down'));

    await expect(run()).rejects.toMatchObject({ code: 'ENTITLEMENTS_UNAVAILABLE', status: 503 });
  });
});

describe('a Highlight pick only bought credit opens (ADR-350)', () => {
  const service = new AccessControlService({} as unknown as PaygMeter);

  beforeEach(() => {
    vi.clearAllMocks();
    getEntitlements.mockResolvedValue(entitlements({ creditUnlockedModels: ['OPENAI/gpt-5'] }));
    isExposed.mockResolvedValue(true);
    getCostClass.mockResolvedValue(ModelCostClass.PREMIUM);
    hasPublishedPrice.mockResolvedValue(true);
    resolveCapabilities.mockResolvedValue({ vision: MediaCapabilityState.SUPPORTED });
  });

  it("passes when the user's wallet pays", async () => {
    await expect(service.assertCanUseHighlightPick('u1', PICK)).resolves.toBeUndefined();
  });

  it('is refused when the platform pays', async () => {
    await expect(service.assertCanUsePlatformHighlightPick('u1', PICK)).rejects.toMatchObject({
      code: 'HIGHLIGHT_MODEL_NOT_ALLOWED',
    });
  });
});
