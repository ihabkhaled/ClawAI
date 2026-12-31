import { type Mock, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { type UserEntitlements } from '@claw/shared-entitlements';
import { ModelCostClass, PlanModelAccessMode } from '@claw/shared-types';

import { ImageGenerationStatus } from '../../../generated/prisma';
import { contentSafetyStub } from '../../content-safety/__tests__/fixtures/content-safety.fixture';
import { imageFailure } from '../adapter.utilities/provider-error.utility';
import { ImageFailureCode } from '../../../common/enums';
import { ImagePlanGateManager } from '../managers/image-plan-gate.manager';
import { ImageGenerationService } from '../services/image-generation.service';
import type { ImageGenerationRecord } from '../types/image-generation.types';
import { mediaSettingsStub } from './fixtures/media-settings.fixture';

// The per-plan model check on the picture routes chat never sees: `retry-alternate`, which takes a model from
// the body, and the models this service picks by itself (the next one of the chain, an AUTO fallback).

const GEMINI = { provider: 'IMAGE_GEMINI', model: 'gemini-nano-banana-2.1' };
const OPENAI = { provider: 'IMAGE_OPENAI', model: 'gpt-image-2.6-flare' };
const LOCAL = { provider: 'IMAGE_LOCAL', model: 'sdxl-turbo' };
const HIDDEN_GEMINI = ['GEMINI/gemini-nano-banana-2.1', 'IMAGE_GEMINI/gemini-nano-banana-2.1'];
const HIDDEN_OPENAI = ['OPENAI/gpt-image-2.6-flare', 'IMAGE_OPENAI/gpt-image-2.6-flare'];

const plan = (overrides: Partial<UserEntitlements> = {}): UserEntitlements =>
  ({
    userId: 'user-1',
    role: 'USER',
    isAdmin: false,
    permissions: [],
    plan: { featureGates: { allowImageGeneration: true } },
    modelAccessMode: PlanModelAccessMode.ALLOW_ALL,
    allowedModels: [],
    allowedProviders: [],
    hiddenModels: [],
    creditUnlockedModels: [],
    ...overrides,
  }) as unknown as UserEntitlements;

const listed = (provider: string, model: string): UserEntitlements['allowedModels'][number] =>
  ({ provider, model, isAllowed: true, allowAsPrimary: true }) as never;

type Harness = {
  service: ImageGenerationService;
  createSuccessor: Mock;
  execute: Mock;
  updateStatus: Mock;
  getEntitlements: Mock;
};

const build = (
  answer: () => Promise<UserEntitlements>,
  current: { provider: string; model: string; status?: ImageGenerationStatus } = OPENAI,
  costClassOf: Mock = vi.fn().mockResolvedValue(ModelCostClass.STANDARD),
): Harness => {
  const rows = new Map<string, ImageGenerationRecord>();
  const row = (id: string, data: object): ImageGenerationRecord => {
    const made = {
      id,
      userId: 'user-1',
      prompt: 'a lighthouse',
      originalPrompt: null,
      width: 1024,
      height: 1024,
      supersededById: null,
      status: ImageGenerationStatus.QUEUED,
      assets: [],
      ...data,
    } as unknown as ImageGenerationRecord;
    rows.set(id, made);
    return made;
  };
  row('img-1', current);
  const createSuccessor = vi.fn(async (_from: string, data: object) =>
    row(`img-${String(rows.size + 1)}`, data),
  );
  const execute = vi
    .fn()
    .mockRejectedValue(imageFailure(ImageFailureCode.PROVIDER_FAILURE, 'down'));
  const updateStatus = vi.fn(async (id: string) => rows.get(id));
  const getEntitlements = vi.fn(answer);
  const service = new ImageGenerationService(
    {
      create: vi.fn(async (data: object) => row('img-1', data)),
      createSuccessor,
      findById: vi.fn(async (id: string) => rows.get(id) ?? null),
      updateStatus,
      updateStatusIfActive: vi.fn(async (id: string) => rows.get(id)),
      createEvent: vi.fn(),
      findReferenceAsset: vi.fn().mockResolvedValue(null),
      findMaskAsset: vi.fn().mockResolvedValue(null),
      findAdditionalReferenceAssets: vi.fn().mockResolvedValue([]),
    } as never,
    { execute, settle: vi.fn(), releaseUnpersisted: vi.fn() } as never,
    { publish: vi.fn() } as never,
    { publish: vi.fn().mockResolvedValue(undefined) } as never,
    new ImagePlanGateManager({ getEntitlements } as never, { getCostClass: costClassOf } as never),
    mediaSettingsStub(),
    contentSafetyStub(),
  );
  return { service, createSuccessor, execute, updateStatus, getEntitlements };
};

const alternate = (
  h: Harness,
  pick?: { provider: string; model: string },
): Promise<ImageGenerationRecord> =>
  h.service.retryWithAlternateModelForUser('img-1', 'user-1', pick?.provider, pick?.model);

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
};

const triedModels = (h: Harness): string[] =>
  h.createSuccessor.mock.calls.map(([, data]) => {
    const { provider, model } = data as { provider: string; model: string };
    return `${provider}/${model}`;
  });

const classPlan = (classes: ModelCostClass[], extra: Partial<UserEntitlements> = {}) =>
  plan({
    modelAccessMode: PlanModelAccessMode.ALLOW_COST_CLASSES,
    allowedCostClasses: classes,
    ...extra,
  });

describe('retry-alternate with a model from the body', () => {
  it.each([
    ['a hidden model', plan({ hiddenModels: HIDDEN_GEMINI })],
    ['any model while everything is hidden', plan({ hiddenModels: ['*'] })],
    ['a model off the allow-list', plan({ modelAccessMode: PlanModelAccessMode.ALLOW_LIST })],
    ['any model on a deny-all plan', plan({ modelAccessMode: PlanModelAccessMode.DENY_ALL })],
    ['a class off the plan', classPlan([ModelCostClass.FREE])],
  ])('refuses %s with the code of chat, before any row or provider call', async (_name, ent) => {
    const h = build(async () => ent);

    await expect(alternate(h, GEMINI)).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
      status: HttpStatus.FORBIDDEN,
    });
    await flush();

    expect(h.createSuccessor).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('refuses it on the internal route too', async () => {
    const h = build(async () => plan({ hiddenModels: HIDDEN_GEMINI }));

    await expect(
      h.service.retryWithAlternateModel('img-1', GEMINI.provider, GEMINI.model),
    ).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
  });

  it('is not fooled by another spelling of a hidden model', async () => {
    const h = build(async () => plan({ hiddenModels: HIDDEN_GEMINI }));

    await expect(
      alternate(h, { provider: 'IMAGE_GEMINI', model: 'models/Gemini-Nano-Banana-2.1' }),
    ).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
  });

  it.each([
    ['an allow-all plan', plan()],
    ['a class on the plan', classPlan([ModelCostClass.STANDARD])],
    [
      'a list naming the connector the model belongs to',
      plan({
        modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
        allowedModels: [listed('GEMINI', GEMINI.model)],
      }),
    ],
    [
      'a model bought credit opens, picked by name',
      classPlan([ModelCostClass.FREE], { creditUnlockedModels: HIDDEN_GEMINI }),
    ],
    ['an administrator', plan({ isAdmin: true, hiddenModels: ['*'] })],
  ])('lets %s through', async (_name, ent) => {
    const h = build(async () => ent);

    await alternate(h, GEMINI);

    expect(triedModels(h)).toEqual(['IMAGE_GEMINI/gemini-nano-banana-2.1']);
  });

  it.each([
    ['GEMINI', 'IMAGE_GEMINI', { allowAsPrimary: false }],
    ['GEMINI', 'IMAGE_GEMINI', { isAllowed: false }],
    ['IMAGE_GEMINI', 'GEMINI', { allowAsPrimary: false }],
    ['IMAGE_GEMINI', 'GEMINI', { isAllowed: false }],
  ])('a row under %s refuses the model asked for as %s: %o', async (row, asked, refusal) => {
    const refusing = { ...listed(row, GEMINI.model), ...refusal };
    for (const ent of [
      classPlan([ModelCostClass.STANDARD], { allowedModels: [refusing] }),
      // A row that allows it under the other name does not outvote the refusal.
      plan({
        modelAccessMode: PlanModelAccessMode.ALLOW_LIST,
        allowedModels: [listed(asked, GEMINI.model), refusing],
      }),
    ]) {
      const h = build(async () => ent);
      await expect(alternate(h, { provider: asked, model: GEMINI.model })).rejects.toMatchObject({
        code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
      });
      expect(h.createSuccessor).not.toHaveBeenCalled();
    }
  });

  it('asks the class under the connector the price is stored under', async () => {
    const costClassOf = vi.fn().mockResolvedValue(ModelCostClass.STANDARD);
    const h = build(async () => classPlan([ModelCostClass.STANDARD]), OPENAI, costClassOf);

    await alternate(h, GEMINI);

    expect(costClassOf).toHaveBeenCalledWith('GEMINI', GEMINI.model);
  });

  it('refuses a model whose class cannot be read', async () => {
    const h = build(
      async () => classPlan(Object.values(ModelCostClass)),
      OPENAI,
      vi.fn().mockResolvedValue(null),
    );

    await expect(alternate(h, GEMINI)).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
    });
  });

  it('answers 503 and starts nothing while auth-service is away', async () => {
    const h = build(async () => Promise.reject(new Error('down')));

    await expect(alternate(h, GEMINI)).rejects.toMatchObject({ code: 'ENTITLEMENTS_UNAVAILABLE' });
    expect(h.createSuccessor).not.toHaveBeenCalled();
  });
});

describe('a plain retry runs the model of the job again', () => {
  const retry = (h: Harness): Promise<ImageGenerationRecord> =>
    h.service.retryGenerationForUser('img-1', 'user-1');

  it.each([
    ['is hidden now', plan({ hiddenModels: HIDDEN_OPENAI })],
    ['left the allow-list', plan({ modelAccessMode: PlanModelAccessMode.ALLOW_LIST })],
    ['is in a class the plan lost', classPlan([ModelCostClass.FREE])],
  ])('refuses when the model %s, and queues nothing', async (_name, ent) => {
    const h = build(async () => ent);

    await expect(retry(h)).rejects.toMatchObject({
      code: 'MODEL_NOT_ALLOWED_FOR_PLAN',
      status: HttpStatus.FORBIDDEN,
    });
    await flush();

    expect(h.updateStatus).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('refuses a cancelled job too, before a new one is made', async () => {
    const h = build(async () => plan({ hiddenModels: HIDDEN_OPENAI }), {
      ...OPENAI,
      status: ImageGenerationStatus.CANCELLED,
    });

    await expect(retry(h)).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    expect(h.createSuccessor).not.toHaveBeenCalled();
  });

  it('runs again when the plan still allows the model', async () => {
    const h = build(async () => plan());

    await retry(h);
    await flush();

    expect(h.execute).toHaveBeenCalled();
  });
});

describe('a model this service picks by itself', () => {
  it('retry-alternate with no model skips a hidden one', async () => {
    const h = build(async () => plan({ hiddenModels: HIDDEN_OPENAI }), GEMINI);

    await alternate(h);

    expect(triedModels(h)).toEqual(['IMAGE_LOCAL/sdxl-turbo']);
  });

  it('retry-alternate with no model keeps the usual next one when it is allowed', async () => {
    const h = build(async () => plan(), GEMINI);

    await alternate(h);

    expect(triedModels(h)).toEqual(['IMAGE_OPENAI/gpt-image-2.6-flare']);
  });

  it('retry-alternate refuses when no model of the chain is on the plan', async () => {
    const h = build(async () => plan({ hiddenModels: ['*'] }), GEMINI);

    await expect(alternate(h)).rejects.toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    expect(h.createSuccessor).not.toHaveBeenCalled();
  });

  it('never picks a model only bought credit opens', async () => {
    const h = build(async () => plan({ creditUnlockedModels: HIDDEN_OPENAI }), GEMINI);

    await alternate(h);

    expect(triedModels(h)).toEqual(['IMAGE_LOCAL/sdxl-turbo']);
  });

  const auto = (h: Harness): Promise<ImageGenerationRecord> =>
    h.service.enqueueGeneration({
      ...GEMINI,
      prompt: 'a lighthouse',
      userId: 'user-1',
      isAutoMode: true,
    });

  it('an AUTO fallback skips a hidden model', async () => {
    const h = build(async () => plan({ hiddenModels: HIDDEN_OPENAI }));

    await auto(h);
    await flush();

    expect(triedModels(h)[0]).toBe('IMAGE_LOCAL/sdxl-turbo');
    expect(triedModels(h)).not.toContain('IMAGE_OPENAI/gpt-image-2.6-flare');
  });

  it('a cost-class plan still falls back to the local runtime, which has no price', async () => {
    const costClassOf = vi.fn().mockResolvedValue(null);
    const h = build(async () => classPlan([ModelCostClass.FREE]), GEMINI, costClassOf);

    await auto(h);
    await flush();

    expect(triedModels(h)[0]).toBe(`${LOCAL.provider}/${LOCAL.model}`);
  });

  it('an AUTO fallback ends when the plan cannot be read', async () => {
    let calls = 0;
    const h = build(async () => {
      calls += 1;
      return calls === 1 ? plan() : Promise.reject(new Error('down'));
    });

    await auto(h);
    await flush();

    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.createSuccessor).not.toHaveBeenCalled();
  });
});
