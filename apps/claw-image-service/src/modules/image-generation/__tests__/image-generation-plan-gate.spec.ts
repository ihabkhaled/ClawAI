import { type Mock, type MockInstance, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import {
  EntitlementsRequestError,
  type PlanFeatureGates,
  type UserEntitlements,
} from '@claw/shared-entitlements';

import { BusinessException } from '../../../common/errors';
import { ImageGenerationStatus } from '../../../generated/prisma';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { ImageExecutionManager } from '../managers/image-execution.manager';
import { ImagePlanGateManager } from '../managers/image-plan-gate.manager';
import {
  contentSafetyStub,
  fakeJudge,
  NEUTRAL_ANSWER,
  safetySettingsStub,
} from '../../content-safety/__tests__/fixtures/content-safety.fixture';
import { ContentSafetyMetricsService } from '../../content-safety/services/content-safety-metrics.service';
import { ContentSafetyService } from '../../content-safety/services/content-safety.service';
import type { ContentSafetyPort } from '../../content-safety/types/content-safety.types';
import { mediaSettingsStub } from './fixtures/media-settings.fixture';
import { ImageGenerationService } from '../services/image-generation.service';
import type { ImageGenerationRecord } from '../types/image-generation.types';

// ADR-122: image generation and image edit are the paid half of the media
// split, and image-service — the service that executes them — refuses a plan
// without `allowImageGeneration` before a row, a PAYG hold or a provider call.

const FREE_GATES = { allowImageGeneration: false } as PlanFeatureGates;
const PAID_GATES = { allowImageGeneration: true } as PlanFeatureGates;

const entitlements = (gates: PlanFeatureGates, isAdmin = false): UserEntitlements => ({
  userId: 'user-1',
  role: isAdmin ? 'ADMIN' : 'USER',
  isAdmin,
  permissions: [],
  plan: {
    id: 'plan-1',
    slug: 'free',
    name: 'Free',
    isTrial: true,
    trialEndsAt: null,
    isTrialExpired: false,
    limits: {
      dailyTokens: 50_000,
      weeklyTokens: null,
      monthlyTokens: null,
      chatsPerDay: null,
      messagesPerDay: null,
      workspaceConnections: null,
      contextPacks: null,
      memoryItems: null,
      maxVideoSeconds: 60,
      maxInstalledPlugins: 5,
      maxUserMcpServers: 0,
      maxPluginCallsPerDay: 20,
    },
    featureGates: gates,
  },
  allowedModels: [],
  allowedProviders: [],
  quota: { dailyLimit: 0, used: 0, remaining: 0, unlimited: false, adminBypass: false },
});

const record = (overrides: Partial<ImageGenerationRecord> = {}): ImageGenerationRecord => ({
  id: 'img-1',
  userId: 'user-1',
  threadId: null,
  userMessageId: null,
  assistantMessageId: null,
  prompt: 'a lighthouse at dusk',
  originalPrompt: null,
  revisedPrompt: null,
  provider: 'IMAGE_OPENAI',
  model: 'gpt-image-1',
  width: 1024,
  height: 1024,
  quality: null,
  style: null,
  status: ImageGenerationStatus.FAILED,
  errorCode: null,
  errorMessage: null,
  startedAt: null,
  completedAt: null,
  latencyMs: null,
  supersededById: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  assets: [],
  ...overrides,
});

const captureError = async (promise: Promise<unknown>): Promise<BusinessException> => {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(BusinessException);
  return error as BusinessException;
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  }
};

type Harness = {
  service: ImageGenerationService;
  manager: ImageExecutionManager;
  getEntitlements: Mock;
  reserve: Mock;
  execute: MockInstance<ImageExecutionManager['execute']>;
  create: Mock;
  updateStatus: Mock;
  fetchSpy: Mock;
};

/**
 * A REAL gate over a mocked auth adapter, and a REAL execution manager over a
 * mocked PAYG meter — so "no hold and no provider call" is asserted on the
 * objects that would actually do them, not on a stub that could never have.
 */
const build = (
  answer: () => Promise<UserEntitlements>,
  settings = mediaSettingsStub(),
  safety: ContentSafetyPort = contentSafetyStub(),
): Harness => {
  const getEntitlements = vi.fn(answer);
  const reserve = vi.fn();
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  const executionManager = new ImageExecutionManager(
    {} as never,
    { reserve } as never,
    {} as never,
    settings,
    { assertTrialLive: vi.fn() } as never,
  );
  const execute = vi.spyOn(executionManager, 'execute');
  const create = vi.fn().mockResolvedValue(record({ status: ImageGenerationStatus.QUEUED }));
  const updateStatus = vi.fn().mockResolvedValue(record());
  const repo = {
    create,
    updateStatus,
    findById: vi.fn().mockResolvedValue(record({ status: ImageGenerationStatus.QUEUED })),
    createEvent: vi.fn().mockResolvedValue(undefined),
    findReferenceAsset: vi.fn().mockResolvedValue(null),
    findMaskAsset: vi.fn().mockResolvedValue(null),
    findAdditionalReferenceAssets: vi.fn().mockResolvedValue([]),
    createSuccessor: create,
    createAsset: vi.fn().mockResolvedValue({
      id: 'asset-1',
      url: '/api/v1/files/download/file-1',
      downloadUrl: '/api/v1/files/download/file-1',
      mimeType: 'image/png',
      width: null,
      height: null,
      sizeBytes: null,
    }),
  };
  const service = new ImageGenerationService(
    repo as never,
    executionManager,
    { publish: vi.fn() } as never,
    { publish: vi.fn().mockResolvedValue(undefined) } as never,
    new ImagePlanGateManager({ getEntitlements } as never, { getCostClass: vi.fn() } as never),
    settings,
    safety,
  );
  return {
    service,
    manager: executionManager,
    getEntitlements,
    reserve,
    execute,
    create,
    updateStatus,
    fetchSpy,
  };
};

const GENERATE = {
  prompt: 'a lighthouse at dusk',
  provider: 'IMAGE_OPENAI',
  model: 'gpt-image-1',
  userId: 'user-1',
};

describe('image generation plan gate (ADR-122)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('a free plan', () => {
    const free = (): Harness => build(async () => entitlements(FREE_GATES));

    it('is refused on the chat-dispatched internal generate with 403 PLAN_FEATURE_DISABLED', async () => {
      const h = free();

      const error = await captureError(h.service.enqueueGeneration(GENERATE));
      await flush();

      expect(error.getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect(error.code).toBe('PLAN_FEATURE_DISABLED');
      expect(h.getEntitlements).toHaveBeenCalledWith('user-1', { creditPays: true });
      expect(h.create).not.toHaveBeenCalled();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
      expect(h.fetchSpy).not.toHaveBeenCalled();
    });

    it('is refused for an image EDIT (a reference image) the same way', async () => {
      const h = free();

      const error = await captureError(
        h.service.enqueueGeneration({
          ...GENERATE,
          referenceImageBase64: 'aGVsbG8=',
          referenceImageMimeType: 'image/png',
        }),
      );

      expect(error.code).toBe('PLAN_FEATURE_DISABLED');
      expect(h.reserve).not.toHaveBeenCalled();
    });

    it.each([
      ['internal retry', (h: Harness) => h.service.retryGeneration('img-1')],
      ['owner retry', (h: Harness) => h.service.retryGenerationForUser('img-1', 'user-1')],
      [
        'internal retry-alternate',
        (h: Harness) => h.service.retryWithAlternateModel('img-1', 'IMAGE_GEMINI', 'g'),
      ],
      [
        'owner retry-alternate',
        (h: Harness) =>
          h.service.retryWithAlternateModelForUser('img-1', 'user-1', 'IMAGE_GEMINI', 'g'),
      ],
    ])('is refused on %s before the job is re-queued or billed', async (_name, run) => {
      const h = free();

      const error = await captureError(run(h));
      await flush();

      expect(error.code).toBe('PLAN_FEATURE_DISABLED');
      expect(h.updateStatus).not.toHaveBeenCalled();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
    });
  });

  describe('a paid plan', () => {
    it('proceeds to the job on the internal generate', async () => {
      const h = build(async () => entitlements(PAID_GATES));
      h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

      await h.service.enqueueGeneration(GENERATE);
      await flush();

      expect(h.create).toHaveBeenCalledTimes(1);
      expect(h.execute).toHaveBeenCalledTimes(1);
    });

    it('proceeds on a retry', async () => {
      const h = build(async () => entitlements(PAID_GATES));
      h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

      await h.service.retryGenerationForUser('img-1', 'user-1');
      await flush();

      expect(h.updateStatus).toHaveBeenCalled();
      expect(h.execute).toHaveBeenCalled();
    });
  });

  describe('the admin picture switch (media.image.enabled)', () => {
    const paid = (settings: ReturnType<typeof mediaSettingsStub>): Harness =>
      build(async () => entitlements(PAID_GATES), settings);
    const off = mediaSettingsStub({ [MEDIA_SETTING_KEYS.imageEnabled]: false });
    const masterOff = mediaSettingsStub({ [MEDIA_SETTING_KEYS.enabled]: false });

    it.each([
      ['picture switch off', off],
      ['master media switch off', masterOff],
    ])('refuses a new job with 503 IMAGE_GENERATION_DISABLED when the %s', async (_name, s) => {
      const h = paid(s);

      const error = await captureError(h.service.enqueueGeneration(GENERATE));
      await flush();

      expect(error.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      expect(error.code).toBe('IMAGE_GENERATION_DISABLED');
      expect(h.getEntitlements).not.toHaveBeenCalled();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
      expect(h.fetchSpy).not.toHaveBeenCalled();
    });

    it('refuses an edit the same way', async () => {
      const h = paid(off);

      const error = await captureError(
        h.service.enqueueGeneration({
          ...GENERATE,
          referenceImageBase64: 'aGVsbG8=',
          referenceImageMimeType: 'image/png',
        }),
      );

      expect(error.code).toBe('IMAGE_GENERATION_DISABLED');
      expect(h.reserve).not.toHaveBeenCalled();
    });

    it.each([
      ['retry', (h: Harness) => h.service.retryGeneration('img-1')],
      ['owner retry', (h: Harness) => h.service.retryGenerationForUser('img-1', 'user-1')],
      [
        'retry-alternate',
        (h: Harness) => h.service.retryWithAlternateModel('img-1', 'IMAGE_GEMINI', 'g'),
      ],
    ])('refuses a %s before the job is re-queued or billed', async (_name, run) => {
      const h = paid(off);

      const error = await captureError(run(h));
      await flush();

      expect(error.code).toBe('IMAGE_GENERATION_DISABLED');
      expect(h.updateStatus).not.toHaveBeenCalled();
      expect(h.create).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
    });

    it('refuses an attempt that is already queued (fallback rung, restart) before any hold', async () => {
      const h = paid(off);

      const error = await captureError(
        h.manager.execute({ ...GENERATE, requestId: 'gen-1:attempt-a' } as never),
      );

      expect(error.code).toBe('IMAGE_GENERATION_DISABLED');
      expect(h.reserve).not.toHaveBeenCalled();
      expect(h.fetchSpy).not.toHaveBeenCalled();
    });

    it('lets a job through while both switches are on', async () => {
      const h = paid(mediaSettingsStub());
      h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

      await h.service.enqueueGeneration(GENERATE);
      await flush();

      expect(h.create).toHaveBeenCalledTimes(1);
      expect(h.execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('the content check (rule 78, item 10)', () => {
    const refusing = { ...NEUTRAL_ANSWER, minor: 1 };
    const gated = (judge = fakeJudge()): { h: Harness; judge: ReturnType<typeof fakeJudge> } => {
      const safety = new ContentSafetyService(
        judge,
        safetySettingsStub(),
        new ContentSafetyMetricsService(),
      );
      return { h: build(async () => entitlements(PAID_GATES), mediaSettingsStub(), safety), judge };
    };

    it('refuses a new picture with 422 before any row, hold or vendor call', async () => {
      const { h } = gated(fakeJudge(refusing));

      const error = await captureError(h.service.enqueueGeneration(GENERATE));
      await flush();

      expect(error.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(error.code).toBe('CONTENT_NOT_ALLOWED');
      expect(h.create).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.fetchSpy).not.toHaveBeenCalled();
    });

    it('refuses an edit the same way and hands every reference picture to the judge', async () => {
      const { h, judge } = gated(fakeJudge(refusing));

      const error = await captureError(
        h.service.enqueueGeneration({
          ...GENERATE,
          provider: 'IMAGE_GEMINI',
          model: 'gemini-nano-banana-2.1',
          referenceImageBase64: 'aGVsbG8=',
          referenceImageMimeType: 'image/png',
          additionalReferences: [{ base64: 'd29ybGQ=', mimeType: 'image/jpeg' }],
        }),
      );

      expect(error.code).toBe('CONTENT_NOT_ALLOWED');
      expect(judge.judge.mock.calls[0]?.[0].pictures).toEqual([
        { base64: 'aGVsbG8=', mimeType: 'image/png' },
        { base64: 'd29ybGQ=', mimeType: 'image/jpeg' },
      ]);
      expect(h.create).not.toHaveBeenCalled();
    });

    it('leaves an allowed picture exactly as it was: one row, one job, one judge call', async () => {
      const { h, judge } = gated();
      h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

      await h.service.enqueueGeneration(GENERATE);
      await flush();

      expect(h.create).toHaveBeenCalledTimes(1);
      expect(h.execute).toHaveBeenCalledTimes(1);
      // The enqueue check and the attempt check are the same words: the second is a cache hit.
      expect(judge.judge).toHaveBeenCalledTimes(1);
    });

    it('lets a picture continue on the vendor filters when the judge is silent', async () => {
      const { h } = gated(fakeJudge({ answered: false, reason: 'TIMEOUT' }));
      h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

      await h.service.enqueueGeneration(GENERATE);
      await flush();

      expect(h.create).toHaveBeenCalledTimes(1);
      expect(h.execute).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['retry', (h: Harness) => h.service.retryGeneration('img-1')],
      ['owner retry', (h: Harness) => h.service.retryGenerationForUser('img-1', 'user-1')],
    ])('refuses a %s attempt before any hold', async (_name, run) => {
      const { h } = gated(fakeJudge(refusing));

      await run(h).catch(() => undefined);
      await flush();

      expect(h.execute).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
      expect(h.updateStatus).toHaveBeenCalledWith(
        expect.anything(),
        'FAILED',
        expect.objectContaining({ errorCode: 'CONTENT_NOT_ALLOWED' }),
      );
    });
  });

  describe('the reference picture count', () => {
    const pictures = (count: number): Record<string, unknown> => ({
      referenceImageBase64: 'aGVsbG8=',
      referenceImageMimeType: 'image/png',
      additionalReferences: Array.from({ length: count - 1 }, () => ({
        base64: 'aGVsbG8=',
        mimeType: 'image/png',
      })),
    });
    const paid = (): Harness => build(async () => entitlements(PAID_GATES));

    it('refuses 422 with the maximum when a picked OpenAI model gets two pictures', async () => {
      const h = paid();

      const error = await captureError(
        h.service.enqueueGeneration({ ...GENERATE, ...pictures(2) }),
      );

      expect(error.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(error.code).toBe('IMAGE_TOO_MANY_REFERENCES');
      expect((error.getResponse() as { details: { max: number } }).details.max).toBe(1);
      expect(h.create).not.toHaveBeenCalled();
      expect(h.reserve).not.toHaveBeenCalled();
    });

    it('holds an AUTO job to the admin cap (4 by default), not to the first provider', async () => {
      const h = paid();

      const error = await captureError(
        h.service.enqueueGeneration({ ...GENERATE, isAutoMode: true, ...pictures(5) }),
      );

      expect(error.code).toBe('IMAGE_TOO_MANY_REFERENCES');
      expect((error.getResponse() as { details: { max: number } }).details.max).toBe(4);
    });

    it('lets an AUTO job with four pictures through', async () => {
      const h = paid();
      h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

      await h.service.enqueueGeneration({ ...GENERATE, isAutoMode: true, ...pictures(4) });
      await flush();

      expect(h.create).toHaveBeenCalledTimes(1);
    });
  });

  it('lets ADMIN through even on a plan that locks the feature', async () => {
    const h = build(async () => entitlements(FREE_GATES, true));
    h.execute.mockResolvedValue({ fileId: 'file-1', revisedPrompt: null, latencyMs: 5 });

    await h.service.enqueueGeneration(GENERATE);

    expect(h.create).toHaveBeenCalledTimes(1);
  });

  it('fails CLOSED with 503 ENTITLEMENTS_UNAVAILABLE when auth-service cannot answer', async () => {
    const h = build(async () => {
      throw new TypeError('fetch failed');
    });

    const error = await captureError(h.service.enqueueGeneration(GENERATE));

    expect(error.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(error.code).toBe('ENTITLEMENTS_UNAVAILABLE');
    expect(h.create).not.toHaveBeenCalled();
    expect(h.reserve).not.toHaveBeenCalled();
  });

  it('passes auth-service stated refusals through with their own code', async () => {
    const h = build(async () => {
      throw new EntitlementsRequestError(HttpStatus.FORBIDDEN, 'PLAN_TRIAL_EXPIRED');
    });

    const error = await captureError(h.service.enqueueGeneration(GENERATE));

    expect(error.code).toBe('PLAN_TRIAL_EXPIRED');
    expect(error.getStatus()).toBe(HttpStatus.FORBIDDEN);
  });
});
