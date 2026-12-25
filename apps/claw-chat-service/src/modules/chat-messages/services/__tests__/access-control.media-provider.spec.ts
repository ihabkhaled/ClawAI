import type { PaygMeter } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { costClassKey } from '../../utilities/model-cost-class-key.utility';
import { AccessControlService } from '../access-control.service';

const getEntitlements = vi.fn();
const isExposed = vi.fn();

// Routing stores prices under the connector only, so an adapter name finds nothing.
const PRICES = new Map<string, ModelCostClass>([
  [costClassKey('GEMINI', 'omni'), ModelCostClass.STANDARD],
  [costClassKey('GROK', 'grok-video'), ModelCostClass.CHEAP],
  [costClassKey('OPENAI', 'gpt-image'), ModelCostClass.STANDARD],
  [costClassKey('GEMINI', 'nano-banana'), ModelCostClass.STANDARD],
  [costClassKey('GEMINI', 'veo-dear'), ModelCostClass.ULTRA],
  // Ollama as routing answers it: free under the local name, priced under the cloud name (seed v24).
  [costClassKey('OLLAMA', 'gpt-oss:120b'), ModelCostClass.FREE],
  [costClassKey('OLLAMA_CLOUD', 'gpt-oss:120b'), ModelCostClass.CHEAP],
  [costClassKey('OLLAMA_CLOUD', 'kimi-k3'), ModelCostClass.STANDARD],
]);

vi.mock('../../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return {
      isExposed: (...args: unknown[]) => isExposed(...args),
      getCostClass: async (provider: string, model: string) =>
        PRICES.get(costClassKey(provider, model)) ?? null,
      getCostClasses: async (pairs: ReadonlyArray<{ provider: string; model: string }>) =>
        new Map(
          pairs.map(({ provider, model }) => [
            costClassKey(provider, model),
            PRICES.get(costClassKey(provider, model)) ?? null,
          ]),
        ),
      getModelsAboveFreeCap: async () => new Set<string>(),
    };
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

const plan = (media: boolean): Record<string, unknown> => ({
  userId: 'u1',
  role: 'USER',
  isAdmin: false,
  permissions: ['CHAT_USE'],
  plan: { id: 'p1', slug: 'x', name: 'X', featureGates: { allowImageGeneration: media } },
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: [ModelCostClass.FREE, ModelCostClass.CHEAP, ModelCostClass.STANDARD],
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 50_000, used: 0, remaining: 50_000, unlimited: false },
});

const STARTER = plan(true);
const PRO = {
  ...plan(true),
  allowedCostClasses: [ModelCostClass.STANDARD, ModelCostClass.CHEAP, ModelCostClass.ULTRA],
};
const FREE = plan(false);

const PICKS = [
  ['VIDEO_GEMINI', 'omni'],
  ['VIDEO_GROK', 'grok-video'],
  ['IMAGE_OPENAI', 'gpt-image'],
  ['IMAGE_GEMINI', 'nano-banana'],
] as const;

describe('media adapter picks and the plan', () => {
  let service: AccessControlService;

  beforeEach(() => {
    vi.clearAllMocks();
    isExposed.mockResolvedValue(true);
    service = new AccessControlService({} as unknown as PaygMeter);
  });

  const send = (provider: string, model: string): Promise<unknown> =>
    service['assertModelAllowed'](
      getEntitlements() as never,
      provider,
      model,
      'u1',
    ) as Promise<unknown>;

  const listed = async (provider: string, model: string): Promise<boolean | undefined> => {
    const [entry] = await service.listModelAccess('u1', [{ provider, model }]);
    expect(entry?.provider).toBe(provider);
    return entry?.allowed;
  };

  const as = (ent: Record<string, unknown>): void => {
    getEntitlements.mockReturnValue(ent);
  };

  describe.each([
    ['Starter', STARTER],
    ['Pro', PRO],
  ])('%s', (_name, ent) => {
    it.each(PICKS)('allows %s/%s at send and in the picker', async (provider, model) => {
      as(ent);

      await expect(send(provider, model)).resolves.toBeUndefined();
      await expect(listed(provider, model)).resolves.toBe(true);
    });
  });

  it.each(PICKS)('still refuses %s/%s on a plan without media', async (provider, model) => {
    as(FREE);

    await expect(send(provider, model)).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
    await expect(listed(provider, model)).resolves.toBe(false);
  });

  // The published Ollama cloud prices are for counting money. They must not open a model to any plan.
  it('decides an Ollama pick by its own name, not by the cloud price row', async () => {
    as(FREE);

    await expect(send('OLLAMA', 'gpt-oss:120b')).resolves.toBeUndefined();
    await expect(send('OLLAMA', 'kimi-k3')).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
  });

  it('refuses a hand-written pick of the price-list name, which no connector offers', async () => {
    as(FREE);
    isExposed.mockImplementation(async (provider: string) => provider !== 'OLLAMA_CLOUD');

    await expect(
      service.assertCanSendMessage('u1', { provider: 'OLLAMA_CLOUD', model: 'gpt-oss:120b' }),
    ).rejects.toMatchObject({ status: 403 });
    expect(isExposed).toHaveBeenCalledWith('OLLAMA_CLOUD', 'gpt-oss:120b');
  });

  it.each([
    ['a class above the plan', 'VIDEO_GEMINI', 'veo-dear'],
    ['a model with no price', 'VIDEO_GEMINI', 'unpriced'],
    ['an unknown adapter name', 'VIDEO_ACME', 'omni'],
    ['a local image provider', 'IMAGE_LOCAL', 'omni'],
  ])('refuses %s', async (_name, provider, model) => {
    as(STARTER);

    await expect(send(provider, model)).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
    await expect(listed(provider, model)).resolves.toBe(false);
  });
});
