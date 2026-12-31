import type { PaygMeter, UserEntitlements } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';
import { vi } from 'vitest';

import { costClassKey } from '../../utilities/model-cost-class-key.utility';
import { AccessControlService } from '../access-control.service';

// ADR-350 at the send gate: every plan type and an administrator, asking for a $8 in / $40 out model by
// name. The entitlements are what auth answers before and after a top-up; auth's own matrix is in
// model-access.matrix.spec.ts. No model is ever called.

const getEntitlements = vi.fn();
const getCostClass = vi.fn();

vi.mock('../../clients/model-exposure.client', () => ({
  ModelExposureClient: vi.fn(function () {
    return {
      getCostClass: (...args: unknown[]) => getCostClass(...args),
      getCostClasses: () => Promise.resolve(new Map([[costClassKey('OPENAI', 'astra'), 'ULTRA']])),
      getModelsAboveFreeCap: () => Promise.resolve(new Set()),
      hasPublishedPrice: () => Promise.resolve(true),
      isExposed: () => Promise.resolve(true),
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

const STANDARD_UP = [ModelCostClass.FREE, ModelCostClass.CHEAP, ModelCostClass.STANDARD];
const EVERY_CLASS = [...STANDARD_UP, ModelCostClass.PREMIUM, ModelCostClass.ULTRA];
const KEYS = ['OPENAI/astra'];

const user = (
  classes: ModelCostClass[],
  access: { hiddenModels?: string[]; creditUnlockedModels?: string[] } = {},
): Partial<UserEntitlements> => ({
  userId: 'u1',
  role: 'USER' as UserEntitlements['role'],
  isAdmin: false,
  permissions: ['CHAT_USE'] as UserEntitlements['permissions'],
  plan: { id: 'p', slug: 'p', name: 'P', featureGates: {} } as UserEntitlements['plan'],
  modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
  allowedCostClasses: classes,
  allowedModels: [],
  allowedProviders: [],
  quota: {
    dailyLimit: 50_000,
    used: 0,
    remaining: 50_000,
    unlimited: false,
  } as UserEntitlements['quota'],
  hiddenModels: access.hiddenModels ?? [],
  creditUnlockedModels: access.creditUnlockedModels ?? [],
});

const PLANS: Array<[string, ModelCostClass[]]> = [
  ['free', STANDARD_UP],
  ['starter', STANDARD_UP],
  ['plus', [...STANDARD_UP, ModelCostClass.PREMIUM]],
  ['pro', EVERY_CLASS],
];

describe('AccessControlService and a plan row under another name of the same model', () => {
  it.each([
    ['GEMINI', 'IMAGE_GEMINI', { allowAsPrimary: false }],
    ['GEMINI', 'IMAGE_GEMINI', { isAllowed: false }],
    ['IMAGE_GEMINI', 'GEMINI', { allowAsPrimary: false }],
  ])('a row under %s refuses the model asked for as %s: %o', async (row, asked, refusal) => {
    getCostClass.mockResolvedValue(ModelCostClass.STANDARD);
    getEntitlements.mockResolvedValue({
      ...user(EVERY_CLASS),
      plan: { id: 'p', slug: 'p', name: 'P', featureGates: { allowImageGeneration: true } },
      allowedModels: [
        { provider: row, model: 'nano', isAllowed: true, allowAsPrimary: true, ...refusal },
      ],
    });
    const service = new AccessControlService({} as unknown as PaygMeter);

    await expect(
      service.allowedAutomaticModels('u1', [
        { provider: asked, model: 'nano' },
        { provider: asked, model: 'other' },
      ]),
    ).resolves.toEqual([{ provider: asked, model: 'other' }]);
  });
});

describe('AccessControlService and a model bought credit opens', () => {
  let service: AccessControlService;

  const send = (): Promise<unknown> =>
    service.assertCanSendMessage('u1', { provider: 'OPENAI', model: 'astra' });
  const listed = async (): Promise<unknown> =>
    (await service.listModelAccess('u1', [{ provider: 'OPENAI', model: 'astra' }]))[0];

  beforeEach(() => {
    vi.clearAllMocks();
    getCostClass.mockResolvedValue(ModelCostClass.ULTRA);
    service = new AccessControlService({} as unknown as PaygMeter);
  });

  it.each([undefined, ''])('refuses a model sent with provider %j', async (provider) => {
    getEntitlements.mockResolvedValue(user(EVERY_CLASS, { hiddenModels: KEYS }));
    await expect(
      service.assertCanSendMessage('u1', { provider, model: 'astra' }),
    ).rejects.toMatchObject({ code: 'MODEL_NOT_EXPOSED' });
  });

  it('marks only a model the plan hides', async () => {
    getEntitlements.mockResolvedValue(user(EVERY_CLASS, { hiddenModels: KEYS }));
    await expect(listed()).resolves.toMatchObject({ allowed: false, hidden: true });
  });

  it.each(PLANS)('%s: refused before a top-up, admitted after it', async (_slug, classes) => {
    getEntitlements.mockResolvedValue(user(classes, { hiddenModels: KEYS }));
    await expect(send()).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    await expect(listed()).resolves.toMatchObject({ allowed: false });

    service = new AccessControlService({} as unknown as PaygMeter);
    getEntitlements.mockResolvedValue(user(classes, { creditUnlockedModels: KEYS }));
    await expect(send()).resolves.toBeDefined();
    await expect(listed()).resolves.toMatchObject({ allowed: true, coveredByAllowance: false });
  });

  it.each(PLANS)('%s: the platform never picks the opened model', async (_slug, classes) => {
    getEntitlements.mockResolvedValue(user(classes, { creditUnlockedModels: KEYS }));
    // A routed agent run or a fallback writer, an automatic critic, a platform-paid Highlight pick.
    await expect(service.assertRoutedAgentModel('u1', 'OPENAI', 'astra', {})).rejects.toMatchObject(
      { code: 'MODEL_NOT_ALLOWED_FOR_PLAN' },
    );
    await expect(
      service.mayPlatformReviewWith('u1', { provider: 'OPENAI', model: 'astra' }),
    ).resolves.toBe(false);
    await expect(
      service.assertCanUsePlatformHighlightPick('u1', {
        provider: 'OPENAI',
        model: 'astra',
        promptTokens: 1,
        hasImages: false,
      }),
    ).rejects.toMatchObject({ code: 'HIGHLIGHT_MODEL_NOT_ALLOWED' });
    // The same model named by the user is theirs to use.
    await expect(service.assertRoutedAgentModel('u1', 'OPENAI', 'astra')).resolves.toBeUndefined();
  });

  describe('a list the platform made for the user', () => {
    const DEAR = { provider: 'OPENAI', model: 'astra' };
    const CHEAP = { provider: 'GEMINI', model: 'lite' };
    const filter = (): Promise<unknown> => service.allowedAutomaticModels('u1', [DEAR, CHEAP]);

    beforeEach(() => {
      getCostClass.mockImplementation(async (_provider: string, model: string) =>
        model === 'astra' ? ModelCostClass.ULTRA : ModelCostClass.CHEAP,
      );
    });

    it.each(PLANS)('%s: leaves out a hidden or credit-opened model', async (_slug, classes) => {
      getEntitlements.mockResolvedValue(user(classes, { hiddenModels: KEYS }));
      await expect(filter()).resolves.toEqual([CHEAP]);

      service = new AccessControlService({} as unknown as PaygMeter);
      getEntitlements.mockResolvedValue(user(classes, { creditUnlockedModels: KEYS }));
      await expect(filter()).resolves.toEqual([CHEAP]);
    });

    it('leaves out a model outside the cost classes, or with no known class', async () => {
      getEntitlements.mockResolvedValue(user(STANDARD_UP));
      await expect(filter()).resolves.toEqual([CHEAP]);
      getCostClass.mockResolvedValue(null);
      await expect(filter()).resolves.toEqual([]);
    });

    it('keeps everything for an administrator', async () => {
      getEntitlements.mockResolvedValue({
        ...user([]),
        isAdmin: true,
        plan: null,
        modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
      });
      await expect(filter()).resolves.toEqual([DEAR, CHEAP]);
    });

    it('fails closed when the plan cannot be read', async () => {
      getEntitlements.mockRejectedValue(new Error('down'));
      await expect(filter()).rejects.toThrow();
    });
  });

  it('admits an administrator with no plan and no credit', async () => {
    getEntitlements.mockResolvedValue({
      ...user([]),
      isAdmin: true,
      plan: null,
      modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
    });
    await expect(send()).resolves.toBeDefined();
  });
});
