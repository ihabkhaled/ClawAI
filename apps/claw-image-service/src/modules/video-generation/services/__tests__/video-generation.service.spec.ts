import { vi } from 'vitest';

import { VideoFailureCode } from '../../../../common/enums';
import { BusinessException } from '../../../../common/errors';
import { VideoGenerationStatus } from '../../../../generated/prisma';
import type { VideoGenerationRecord } from '../../types/video-generation.types';
import {
  contentSafetyStub,
  fakeJudge,
  NEUTRAL_ANSWER,
  safetySettingsStub,
} from '../../../content-safety/__tests__/fixtures/content-safety.fixture';
import { ContentSafetyMetricsService } from '../../../content-safety/services/content-safety-metrics.service';
import { ContentSafetyService } from '../../../content-safety/services/content-safety.service';
import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';
import { MEDIA_SETTING_KEYS } from '../../../tunable-settings/constants/media-setting-keys.constants';
import { markHoldClosed } from '../../utilities/video-hold-closed.utility';
import { videoFailure } from '../../utilities/video-provider-error.utility';
import { VideoGenerationService } from '../video-generation.service';

const row = (over: Partial<VideoGenerationRecord> = {}): VideoGenerationRecord => ({
  id: 'gen-1',
  userId: 'user-1',
  threadId: 'thread-1',
  userMessageId: 'msg-1',
  assistantMessageId: null,
  prompt: 'A lighthouse at dusk',
  originalPrompt: null,
  provider: 'VIDEO_GEMINI',
  model: 'veo-3.1-fast-generate-preview',
  durationSeconds: 4,
  aspectRatio: '16:9',
  heightPixels: null,
  isAutoMode: true,
  sourceFileId: null,
  status: VideoGenerationStatus.QUEUED,
  errorCode: null,
  errorMessage: null,
  providerOperationId: 'op-secret',
  startedAt: null,
  completedAt: null,
  latencyMs: null,
  supersededById: null,
  paygReservationId: 'res-secret',
  createdAt: new Date('2026-09-30T10:00:00Z'),
  updatedAt: new Date('2026-09-30T10:00:00Z'),
  assets: [],
  ...over,
});

const RESULT = {
  fileId: 'file-1',
  sizeBytes: 100,
  mimeType: 'video/mp4',
  durationSeconds: 4,
  priceKey: 'gemini-omni-1.2-flash@720p',
  latencyMs: 90_000,
  settlement: { hold: {}, usage: {}, calls: { videoSeconds: 4 } },
};

const clipSettings = (): ReturnType<typeof safetySettingsStub> =>
  safetySettingsStub({
    [MEDIA_SETTING_KEYS.videoClipHeartbeatSeconds]: 10,
    [MEDIA_SETTING_KEYS.videoClipLeaseSeconds]: 45,
    [MEDIA_SETTING_KEYS.videoClipResumeScanSeconds]: 15,
  });

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('VideoGenerationService', () => {
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let execution: Record<string, ReturnType<typeof vi.fn>>;
  let planGate: { assertCanFilm: ReturnType<typeof vi.fn> };
  let sourceImages: { load: ReturnType<typeof vi.fn> };
  let service: VideoGenerationService;

  const dto = {
    prompt: 'A lighthouse at dusk',
    provider: 'VIDEO_GEMINI',
    model: 'veo-3.1-fast-generate-preview',
    userId: 'user-1',
    durationSeconds: 4,
    aspectRatio: '16:9' as const,
    isAutoMode: true,
  };

  beforeEach(() => {
    repo = {
      create: vi.fn().mockResolvedValue(row()),
      createSuccessor: vi.fn(),
      findById: vi.fn(),
      markStarting: vi.fn().mockResolvedValue(true),
      advance: vi.fn().mockResolvedValue(true),
      setOperation: vi.fn(),
      setReservation: vi.fn(),
      addOutputAsset: vi.fn().mockResolvedValue(undefined),
      complete: vi.fn().mockResolvedValue(true),
      fail: vi.fn().mockResolvedValue(true),
      cancelIfActive: vi.fn().mockResolvedValue(true),
      isCancelled: vi.fn().mockResolvedValue(false),
      linkAssistantMessage: vi.fn().mockResolvedValue(1),
    };
    execution = {
      execute: vi.fn().mockResolvedValue(RESULT),
      settle: vi.fn().mockResolvedValue(undefined),
      releaseUnpersisted: vi.fn().mockResolvedValue(undefined),
    };
    planGate = { assertCanFilm: vi.fn().mockResolvedValue(undefined) };
    sourceImages = { load: vi.fn().mockResolvedValue({ base64: 'QUJD', mimeType: 'image/png' }) };
    const { registry, limits } = makeVideoLimits();
    service = new VideoGenerationService(
      repo as never,
      execution as never,
      planGate as never,
      sourceImages as never,
      registry,
      limits,
      contentSafetyStub(),
      clipSettings(),
    );
  });

  describe('after a restart (a job the vendor keeps)', () => {
    const interrupted = (over: Partial<VideoGenerationRecord> = {}): VideoGenerationRecord =>
      row({
        status: VideoGenerationStatus.GENERATING,
        model: 'gemini-omni-1.2-flash',
        providerOperationId: 'omni-job:v1_abc',
        startedAt: new Date(),
        ...over,
      });

    beforeEach(() => {
      execution['settleAbandoned'] = vi.fn().mockResolvedValue(undefined);
      repo['claim'] = vi.fn().mockResolvedValue(true);
      repo['touch'] = vi.fn().mockResolvedValue(undefined);
    });

    afterEach(() => {
      vi.useRealTimers();
      service.onModuleDestroy();
    });

    it.each([
      ['Gemini Omni', 'VIDEO_GEMINI', 'omni-job:v1_abc'],
      ['Veo', 'VIDEO_GEMINI', 'models/veo-3.1-fast-generate-preview/operations/op-1'],
      ['Grok', 'VIDEO_GROK', 'req-abc'],
      ['OpenRouter', 'VIDEO_OPENROUTER', 'job-abc'],
    ])(
      'picks a %s job up with its id and start time, and settles it once',
      async (_n, provider, id) => {
        const running = interrupted({ provider, providerOperationId: id });
        repo['findResumable'] = vi.fn().mockResolvedValue([running]);

        await service.onApplicationBootstrap();
        await flush();

        expect(execution['execute']).toHaveBeenCalledTimes(1);
        expect(execution['execute']).toHaveBeenCalledWith(
          expect.objectContaining({
            requestId: 'video:gen-1',
            resumeOperationId: id,
            heldSince: running.startedAt!.getTime(),
          }),
        );
        expect(repo['markStarting']).not.toHaveBeenCalled();
        expect(repo['complete']).toHaveBeenCalledTimes(1);
        expect(execution['settle']).toHaveBeenCalledTimes(1);
      },
    );

    it('is run by one of two copies of the service only', async () => {
      const running = interrupted();
      let claimed = false;
      repo['findResumable'] = vi.fn().mockResolvedValue([running]);
      repo['claim'] = vi.fn().mockImplementation(() => {
        const won = !claimed;
        claimed = true;
        return Promise.resolve(won);
      });
      const { registry, limits } = makeVideoLimits();
      const other = new VideoGenerationService(
        repo as never,
        execution as never,
        planGate as never,
        sourceImages as never,
        registry,
        limits,
        contentSafetyStub(),
        clipSettings(),
      );

      await Promise.all([service.onApplicationBootstrap(), other.onApplicationBootstrap()]);
      await flush();
      other.onModuleDestroy();

      expect(execution['execute']).toHaveBeenCalledTimes(1);
      expect(repo['addOutputAsset']).toHaveBeenCalledTimes(1);
      expect(execution['settle']).toHaveBeenCalledTimes(1);
    });

    it('touches the row while it works, and never takes its own job twice', async () => {
      vi.useFakeTimers();
      let finish: (value: unknown) => void = () => undefined;
      execution['execute']!.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      repo['findResumable'] = vi.fn().mockResolvedValue([interrupted()]);

      await service.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(repo['touch']!.mock.calls.length).toBeGreaterThanOrEqual(5);
      expect(execution['execute']).toHaveBeenCalledTimes(1);

      finish(RESULT);
      await vi.advanceTimersByTimeAsync(0);
      repo['touch']!.mockClear();
      repo['findResumable']!.mockResolvedValue([]);
      await vi.advanceTimersByTimeAsync(60_000);

      expect(repo['touch']).not.toHaveBeenCalled();
    });

    it('takes a job over later, once the dead copy has been quiet for the lease', async () => {
      vi.useFakeTimers();
      repo['findResumable'] = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([interrupted()]);

      await service.onApplicationBootstrap();
      expect(execution['execute']).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(15_000);

      expect(execution['execute']).toHaveBeenCalledTimes(1);
      const quietBefore = repo['findResumable']!.mock.calls[1]![0] as Date;
      expect(Date.now() - quietBefore.getTime()).toBe(45_000);
    });

    it('only closes the money when the clip was already saved', async () => {
      const asset = { durationSeconds: 3 } as VideoGenerationRecord['assets'][number];
      repo['findResumable'] = vi.fn().mockResolvedValue([interrupted({ assets: [asset] })]);

      await service.onApplicationBootstrap();
      await flush();

      expect(execution['execute']).not.toHaveBeenCalled();
      expect(repo['addOutputAsset']).not.toHaveBeenCalled();
      expect(execution['settleAbandoned']).toHaveBeenCalledWith('res-secret', 3);
    });

    it('leaves alone a row with no time left, a local clip and a row that just ended', async () => {
      repo['findResumable'] = vi
        .fn()
        .mockResolvedValue([
          interrupted({ startedAt: new Date(0) }),
          interrupted({ providerOperationId: 'omni:local-uuid' }),
          interrupted(),
        ]);
      repo['claim']!.mockResolvedValue(false);

      await service.onApplicationBootstrap();
      await flush();

      expect(repo['claim']).toHaveBeenCalledTimes(1);
      expect(execution['execute']).not.toHaveBeenCalled();
    });
  });

  describe('enqueueGeneration', () => {
    it('checks the plan BEFORE any row is written, then returns at once', async () => {
      const record = await service.enqueueGeneration(dto);

      expect(planGate.assertCanFilm).toHaveBeenCalledWith('user-1');
      expect(planGate.assertCanFilm.mock.invocationCallOrder[0]).toBeLessThan(
        repo['create']!.mock.invocationCallOrder[0]!,
      );
      expect(record.id).toBe('gen-1');
      await flush();
    });

    it('keeps the picture size the user asked for on the row, and nothing when none was asked', async () => {
      const grok = { ...dto, provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' };

      await service.enqueueGeneration({ ...grok, heightPixels: 720 });
      await service.enqueueGeneration(grok);
      await flush();

      expect(repo['create']).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ heightPixels: 720 }),
      );
      expect(repo['create']).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ heightPixels: null }),
      );
    });

    it('refuses a size above the admin maximum in words, before any row', async () => {
      const grok = { ...dto, provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' };

      await expect(
        service.enqueueGeneration({ ...grok, heightPixels: 1_080 }),
      ).rejects.toMatchObject({
        code: 'VIDEO_SIZE_NOT_SUPPORTED',
        status: 400,
      });
      expect(repo['create']).not.toHaveBeenCalled();
    });

    it('films at the size stored on the row', async () => {
      repo['create']!.mockResolvedValue(row({ heightPixels: 1_080 }));

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['execute']).toHaveBeenCalledWith(
        expect.objectContaining({ heightPixels: 1_080 }),
      );
    });

    it('refuses a locked plan without writing a row', async () => {
      planGate.assertCanFilm.mockRejectedValue(
        new BusinessException('locked', 'PLAN_FEATURE_DISABLED', 403),
      );

      await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
        code: 'PLAN_FEATURE_DISABLED',
      });
      expect(repo['create']).not.toHaveBeenCalled();
    });

    it('refuses a provider it does not know, including the shut-down OpenAI Sora', async () => {
      await expect(
        service.enqueueGeneration({ ...dto, provider: 'VIDEO_OPENAI' }),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_VIDEO_PROVIDER' });
      expect(repo['create']).not.toHaveBeenCalled();
    });
  });

  describe('running a job', () => {
    it('stores the asset, completes the row, then settles on the seconds', async () => {
      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['markStarting']).toHaveBeenCalledWith('gen-1');
      expect(repo['addOutputAsset']).toHaveBeenCalledWith(
        expect.objectContaining({
          generationId: 'gen-1',
          storageKey: 'file-1',
          durationSeconds: 4,
        }),
      );
      expect(repo['complete']).toHaveBeenCalledWith('gen-1', 90_000);
      expect(execution['settle']).toHaveBeenCalledWith(RESULT.settlement);
      // Settled only AFTER the row says COMPLETED.
      expect(repo['complete']!.mock.invocationCallOrder[0]).toBeLessThan(
        execution['settle']!.mock.invocationCallOrder[0]!,
      );
    });

    it('finalizes, never releases, when a Stop won the race after the vendor made the clip', async () => {
      repo['complete']!.mockResolvedValue(false);

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['settle']).toHaveBeenCalledWith(RESULT.settlement);
      expect(execution['releaseUnpersisted']).not.toHaveBeenCalled();
    });

    it('records a failure with the fixed sentence for its code', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('provider said no', VideoFailureCode.CONTENT_REJECTED, 502),
      );
      repo['createSuccessor']!.mockResolvedValue(row({ id: 'gen-2', provider: 'VIDEO_GROK' }));
      execution['execute']!.mockRejectedValueOnce(
        new BusinessException('provider said no', VideoFailureCode.CONTENT_REJECTED, 502),
      ).mockRejectedValueOnce(
        new BusinessException('also no', VideoFailureCode.CONTENT_REJECTED, 502),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        VideoFailureCode.CONTENT_REJECTED,
        expect.stringContaining('content policy'),
      );
    });

    it('marks a provider timeout TIMED_OUT', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('slow', VideoFailureCode.GENERATION_TIMED_OUT, 502),
      );

      await service.enqueueGeneration({ ...dto, isAutoMode: false });
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'TIMED_OUT',
        VideoFailureCode.GENERATION_TIMED_OUT,
        expect.any(String),
      );
    });

    it('does not run a row that was cancelled before it started', async () => {
      repo['markStarting']!.mockResolvedValue(false);

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['execute']).not.toHaveBeenCalled();
    });

    it('fails the row instead of crashing the process when something escapes the job', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('down', VideoFailureCode.PROVIDER_UNAVAILABLE, 502),
      );
      // AUTO wants a successor row, and creating it blows up.
      repo['create']!.mockResolvedValue(
        row({ provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' }),
      );
      repo['createSuccessor']!.mockRejectedValue(new Error('db gone'));

      await service.enqueueGeneration({
        ...dto,
        provider: 'VIDEO_GROK',
        model: 'grok-imagine-video-1.5-lite',
      });
      await flush();
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        VideoFailureCode.PROVIDER_FAILURE,
        expect.any(String),
      );
    });

    it('does not record a user cancel as a failure', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('cancelled', 'VIDEO_GENERATION_CANCELLED', 409),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).not.toHaveBeenCalled();
    });
  });

  describe('image-to-video', () => {
    it('stores the source file id and passes the owner-checked image to the provider call', async () => {
      repo['create']!.mockResolvedValue(row({ sourceFileId: 'img-1' }));

      await service.enqueueGeneration({ ...dto, sourceFileId: 'img-1' });
      await flush();

      expect(repo['create']).toHaveBeenCalledWith(
        expect.objectContaining({ sourceFileId: 'img-1' }),
      );
      expect(sourceImages.load).toHaveBeenCalledWith('img-1', 'user-1');
      expect(execution['execute']).toHaveBeenCalledWith(
        expect.objectContaining({ sourceImage: { base64: 'QUJD', mimeType: 'image/png' } }),
      );
    });

    it('does not load or send an image for a text-to-video row', async () => {
      await service.enqueueGeneration(dto);
      await flush();

      expect(sourceImages.load).not.toHaveBeenCalled();
      expect(execution['execute']).toHaveBeenCalledWith(
        expect.not.objectContaining({ sourceImage: expect.anything() }),
      );
    });

    it('fails with the fixed sentence, before any hold, and never falls back to another provider', async () => {
      repo['create']!.mockResolvedValue(row({ sourceFileId: 'img-1' }));
      sourceImages.load.mockRejectedValue(
        videoFailure(VideoFailureCode.SOURCE_IMAGE_INVALID, 'refused'),
      );

      await service.enqueueGeneration({ ...dto, sourceFileId: 'img-1' });
      await flush();

      expect(execution['execute']).not.toHaveBeenCalled();
      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        VideoFailureCode.SOURCE_IMAGE_INVALID,
        expect.stringContaining('JPEG, PNG or WebP'),
      );
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
    });

    it('a retry reuses the same source image', async () => {
      repo['findById']!.mockResolvedValue(
        row({ status: VideoGenerationStatus.FAILED, sourceFileId: 'img-1' }),
      );
      repo['createSuccessor']!.mockResolvedValue(row({ id: 'gen-3', sourceFileId: 'img-1' }));

      await service.retryGenerationForUser('gen-1', 'user-1');
      await flush();

      expect(repo['createSuccessor']).toHaveBeenCalledWith(
        'gen-1',
        expect.objectContaining({ sourceFileId: 'img-1' }),
      );
      expect(sourceImages.load).toHaveBeenCalledWith('img-1', 'user-1');
    });
  });

  describe('AUTO fallback', () => {
    it('falls through from Grok to Gemini on a provider failure', async () => {
      execution['execute']!.mockRejectedValueOnce(
        new BusinessException('quota', VideoFailureCode.PROVIDER_QUOTA_EXCEEDED, 502),
      );
      repo['create']!.mockResolvedValue(
        row({ provider: 'VIDEO_GROK', model: 'grok-imagine-video-1.5-lite' }),
      );
      repo['createSuccessor']!.mockResolvedValue(
        row({ id: 'gen-2', provider: 'VIDEO_GEMINI', model: 'gemini-omni-1.2-flash' }),
      );

      await service.enqueueGeneration({
        ...dto,
        provider: 'VIDEO_GROK',
        model: 'grok-imagine-video-1.5-lite',
      });
      await flush();
      await flush();

      expect(repo['createSuccessor']).toHaveBeenCalledWith(
        'gen-1',
        expect.objectContaining({
          provider: 'VIDEO_GEMINI',
          model: 'gemini-omni-1.2-flash',
          isAutoMode: true,
        }),
      );
      expect(execution['execute']).toHaveBeenCalledTimes(2);
    });

    it('stops after the last provider, and never falls back for a manual pick', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('down', VideoFailureCode.PROVIDER_UNAVAILABLE, 502),
      );
      repo['create']!.mockResolvedValue(row());

      await service.enqueueGeneration(dto);
      await flush();
      expect(repo['createSuccessor']).not.toHaveBeenCalled();

      repo['create']!.mockResolvedValue(row({ isAutoMode: false }));
      await service.enqueueGeneration({ ...dto, isAutoMode: false });
      await flush();
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
    });

    it('does not fall back after a credit refusal or a storage failure', async () => {
      execution['execute']!.mockRejectedValueOnce(
        new BusinessException('no credit', 'PAYG_CREDIT_EXHAUSTED', 402),
      );
      await service.enqueueGeneration(dto);
      await flush();

      execution['execute']!.mockRejectedValueOnce(
        new BusinessException('disk', VideoFailureCode.STORAGE_FAILED, 502),
      );
      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['createSuccessor']).not.toHaveBeenCalled();
      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        'PAYG_CREDIT_EXHAUSTED',
        expect.stringContaining('pay-as-you-go credit'),
      );
    });
  });

  it('stops the chain at a monthly plan limit and keeps the code', async () => {
    execution['execute']!.mockRejectedValue(
      new BusinessException('x', 'PROVIDER_COST_BUDGET_EXCEEDED', 402),
    );

    await service.enqueueGeneration(dto);
    await flush();

    expect(execution['execute']).toHaveBeenCalledTimes(1);
    expect(repo['createSuccessor']).not.toHaveBeenCalled();
    expect(repo['fail']).toHaveBeenCalledWith(
      'gen-1',
      'FAILED',
      'PROVIDER_COST_BUDGET_EXCEEDED',
      "You have reached this month's usage limit of your plan.",
    );
  });

  describe('Veo model fallback', () => {
    const rejected = () =>
      new BusinessException(
        'Gemini video generation failed: unsupported',
        VideoFailureCode.PROVIDER_REJECTED,
        502,
      );

    it('tries the next Veo model when one is refused, for a manual pick too', async () => {
      repo['create']!.mockResolvedValue(
        row({ isAutoMode: false, model: 'veo-3.1-generate-preview' }),
      );
      repo['createSuccessor']!.mockResolvedValue(
        row({ id: 'gen-2', isAutoMode: false, model: 'gemini-omni-1.2-flash' }),
      );
      execution['execute']!.mockRejectedValueOnce(rejected());

      await service.enqueueGeneration({
        ...dto,
        isAutoMode: false,
        model: 'models/veo-3.1-generate-preview',
      });
      await flush();
      await flush();

      expect(repo['createSuccessor']).toHaveBeenCalledWith(
        'gen-1',
        expect.objectContaining({
          provider: 'VIDEO_GEMINI',
          model: 'gemini-omni-1.2-flash',
          isAutoMode: false,
        }),
      );
      expect(execution['execute']).toHaveBeenCalledTimes(2);
    });

    it('never moves a refused Veo Lite pick to the dearer Omni model', async () => {
      repo['create']!.mockResolvedValue(
        row({ isAutoMode: false, model: 'veo-3.1-lite-generate-preview' }),
      );
      execution['execute']!.mockRejectedValue(rejected());

      await service.enqueueGeneration({ ...dto, isAutoMode: false });
      await flush();
      await flush();

      expect(repo['createSuccessor']).not.toHaveBeenCalled();
      expect(execution['execute']).toHaveBeenCalledTimes(1);
    });

    it('never revisits a model and stops after the chain for a manual pick', async () => {
      repo['create']!.mockResolvedValue(row({ isAutoMode: false }));
      repo['createSuccessor']!.mockResolvedValueOnce(
        row({ id: 'gen-2', isAutoMode: false, model: 'gemini-omni-1.2-flash' }),
      );
      execution['execute']!.mockRejectedValue(rejected());

      await service.enqueueGeneration({ ...dto, isAutoMode: false });
      for (let i = 0; i < 4; i += 1) {
        await flush();
      }

      expect(repo['createSuccessor']).toHaveBeenCalledTimes(1);
      expect(execution['execute']).toHaveBeenCalledTimes(2);
    });

    it('does not walk the Veo list after a credit refusal', async () => {
      execution['execute']!.mockRejectedValueOnce(
        new BusinessException('no credit', VideoFailureCode.PROVIDER_CREDITS_DEPLETED, 502),
      );
      repo['create']!.mockResolvedValue(row({ isAutoMode: false }));
      await service.enqueueGeneration({ ...dto, isAutoMode: false });
      await flush();
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
    });

    it('stores the provider reason beside a generic rejection', async () => {
      repo['create']!.mockResolvedValue(
        row({ isAutoMode: false, model: 'veo-3.1-generate-preview' }),
      );
      repo['createSuccessor']!.mockResolvedValue(row({ id: 'gen-2', isAutoMode: false }));
      execution['execute']!.mockRejectedValueOnce(rejected());
      await service.enqueueGeneration({ ...dto, isAutoMode: false });
      await flush();
      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        VideoFailureCode.PROVIDER_REJECTED,
        expect.stringContaining('Provider said: unsupported'),
      );
    });
  });

  describe('never buys or gives away a second clip', () => {
    const failOnce = async (): Promise<void> => {
      repo['createSuccessor']!.mockResolvedValue(row({ id: 'gen-2', provider: 'VIDEO_GROK' }));
      await service.enqueueGeneration(dto);
      await flush();
      await flush();
    };

    it('gives the hold back and buys nothing more when the clip cannot be recorded', async () => {
      repo['addOutputAsset']!.mockRejectedValueOnce(new Error('db blip'));

      await failOnce();

      expect(execution['execute']).toHaveBeenCalledTimes(1);
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
      expect(execution['releaseUnpersisted']).toHaveBeenCalledWith(RESULT.settlement);
      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        VideoFailureCode.STORAGE_FAILED,
        expect.any(String),
      );
    });

    it('leaves a saved clip for the resume pass when the row cannot be closed', async () => {
      repo['complete']!.mockRejectedValueOnce(new Error('db blip'));

      await failOnce();

      expect(execution['execute']).toHaveBeenCalledTimes(1);
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
      expect(repo['fail']).not.toHaveBeenCalled();
      expect(execution['releaseUnpersisted']).not.toHaveBeenCalled();
    });

    it('buys nothing more after a failure that already charged for the job', async () => {
      execution['execute']!.mockRejectedValueOnce(
        markHoldClosed(videoFailure(VideoFailureCode.GENERATION_TIMED_OUT, 'no time left')),
      );

      await failOnce();

      expect(execution['execute']).toHaveBeenCalledTimes(1);
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
    });

    it.each([
      ['charges a job the vendor has that nothing is running', 'op-9', 1],
      ['leaves the money of a job the vendor never got', null, 0],
    ])('a Stop %s', async (_name, providerOperationId, times) => {
      execution['settleAbandoned'] = vi.fn().mockResolvedValue(undefined);
      repo['findById']!.mockResolvedValue(
        row({ status: VideoGenerationStatus.GENERATING, providerOperationId }),
      );

      await service.cancelGenerationForUser('gen-1', 'user-1');

      expect(execution['settleAbandoned']).toHaveBeenCalledTimes(times);
      if (times === 1) {
        expect(execution['settleAbandoned']).toHaveBeenCalledWith('res-secret', 4);
      }
    });

    it('a Stop of a job running here leaves the money to that job', async () => {
      execution['settleAbandoned'] = vi.fn().mockResolvedValue(undefined);
      let finish: (value: unknown) => void = () => undefined;
      execution['execute']!.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      repo['findById']!.mockResolvedValue(row({ status: VideoGenerationStatus.GENERATING }));

      await service.enqueueGeneration(dto);
      await service.cancelGenerationForUser('gen-1', 'user-1');

      expect(execution['settleAbandoned']).not.toHaveBeenCalled();
      // Workers are shared between spec files: an unfinished job would keep its heartbeat timer into the next ones.
      finish(RESULT);
      await flush();
      service.onModuleDestroy();
    });
  });

  describe('reading, cancelling, retrying', () => {
    it('hides another user generation behind the same 404 as a missing one', async () => {
      repo['findById']!.mockResolvedValue(row({ userId: 'someone-else' }));

      await expect(service.getWithLatestForUser('gen-1', 'user-1')).rejects.toMatchObject({
        code: 'ENTITY_NOT_FOUND',
      });
      repo['findById']!.mockResolvedValue(null);
      await expect(service.getWithLatestForUser('nope', 'user-1')).rejects.toMatchObject({
        code: 'ENTITY_NOT_FOUND',
      });
    });

    it('never exposes the owner, the provider operation id or the reservation id', async () => {
      repo['findById']!.mockResolvedValue(row());

      const view = await service.getWithLatestForUser('gen-1', 'user-1');
      const json = JSON.stringify(view);

      expect(json).not.toContain('op-secret');
      expect(json).not.toContain('res-secret');
      expect(json).not.toContain('"userId"');
    });

    describe('the stored file of a clip', () => {
      const clip = (fileId: string): VideoGenerationRecord['assets'][number] => ({
        id: 'a1',
        generationId: 'gen-1',
        storageKey: fileId,
        url: `/api/v1/files/download/${fileId}`,
        downloadUrl: `/api/v1/files/download/${fileId}`,
        mimeType: 'video/mp4',
        sizeBytes: 5,
        durationSeconds: 4,
        role: 'OUTPUT' as never,
      });
      const done = VideoGenerationStatus.COMPLETED;

      it('is given to the owner, also when a fallback model made the clip', async () => {
        repo['findById']!.mockResolvedValueOnce(
          row({ status: VideoGenerationStatus.FAILED, supersededById: 'gen-2' }),
        ).mockResolvedValueOnce(row({ id: 'gen-2', status: done, assets: [clip('file-2')] }));

        expect(await service.getStoredFileForUser('gen-1', 'user-1')).toEqual({ fileId: 'file-2' });
      });

      it('is null until the clip was delivered: running, failed, or stopped at the last moment', async () => {
        repo['findById']!.mockResolvedValueOnce(row());
        expect(await service.getStoredFileForUser('gen-1', 'user-1')).toEqual({ fileId: null });

        repo['findById']!.mockResolvedValueOnce(
          row({ status: VideoGenerationStatus.CANCELLED, assets: [clip('file-1')] }),
        );
        expect(await service.getStoredFileForUser('gen-1', 'user-1')).toEqual({ fileId: null });
      });

      it('is a 404 for anybody else', async () => {
        repo['findById']!.mockResolvedValue(row({ status: done, assets: [clip('file-1')] }));

        await expect(service.getStoredFileForUser('gen-1', 'stranger')).rejects.toMatchObject({
          code: 'ENTITY_NOT_FOUND',
        });
      });
    });

    it('follows the AUTO chain to the head and returns it as `latest`', async () => {
      repo['findById']!.mockResolvedValueOnce(
        row({ status: VideoGenerationStatus.FAILED, supersededById: 'gen-2' }),
      ).mockResolvedValueOnce(
        row({
          id: 'gen-2',
          provider: 'VIDEO_GROK',
          status: VideoGenerationStatus.COMPLETED,
          assets: [
            {
              id: 'a1',
              generationId: 'gen-2',
              storageKey: 'f',
              url: '/api/v1/files/download/f',
              downloadUrl: '/api/v1/files/download/f',
              mimeType: 'video/mp4',
              sizeBytes: 5,
              durationSeconds: 4,
              role: 'OUTPUT' as never,
            },
          ],
        }),
      );

      const view = await service.getWithLatestForUser('gen-1', 'user-1');

      expect(view.status).toBe('FAILED');
      expect(view.latest.id).toBe('gen-2');
      expect(view.latest.asset).toMatchObject({
        mimeType: 'video/mp4',
        downloadUrl: '/api/v1/files/download/f',
      });
    });

    it('cancels an active job, idempotently, and reports the status after', async () => {
      repo['findById']!.mockResolvedValueOnce(row()).mockResolvedValueOnce(
        row({ status: VideoGenerationStatus.CANCELLED }),
      );

      expect(await service.cancelGenerationForUser('gen-1', 'user-1')).toEqual({
        id: 'gen-1',
        status: 'CANCELLED',
        cancelled: true,
      });
    });

    it('retries only the latest failed row, as a successor, after the plan check', async () => {
      repo['findById']!.mockResolvedValue(row({ status: VideoGenerationStatus.FAILED }));
      repo['createSuccessor']!.mockResolvedValue(row({ id: 'gen-3' }));

      const retried = await service.retryGenerationForUser('gen-1', 'user-1');

      expect(retried.id).toBe('gen-3');
      expect(planGate.assertCanFilm).toHaveBeenCalledWith('user-1');
      expect(repo['createSuccessor']).toHaveBeenCalledWith(
        'gen-1',
        expect.objectContaining({ prompt: 'A lighthouse at dusk' }),
      );
      await flush();
    });

    it.each([
      [VideoGenerationStatus.COMPLETED, null],
      [VideoGenerationStatus.GENERATING, null],
      [VideoGenerationStatus.FAILED, 'gen-2'],
    ])('refuses to retry a %s row (superseded by %s)', async (status, supersededById) => {
      repo['findById']!.mockResolvedValue(row({ status, supersededById }));

      await expect(service.retryGenerationForUser('gen-1', 'user-1')).rejects.toMatchObject({
        code: 'VIDEO_NOT_RETRYABLE',
      });
      expect(repo['createSuccessor']).not.toHaveBeenCalled();
    });
  });
});

// Rule 78, item 10: the content gate runs on every clip path before any row, hold or vendor call, over a REAL
// gate and a fake judge. The words are neutral placeholders; the judge returns the verdict.
describe('VideoGenerationService: the content check', () => {
  const refusing = { ...NEUTRAL_ANSWER, realPersonSexual: 1 };
  const silent = { answered: false, reason: 'TIMEOUT' } as const;
  const dto = {
    prompt: 'A lighthouse at dusk',
    provider: 'VIDEO_GEMINI',
    model: 'veo-3.1-fast-generate-preview',
    userId: 'user-1',
    durationSeconds: 4,
    aspectRatio: '16:9' as const,
    isAutoMode: true,
  };
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let execution: Record<string, ReturnType<typeof vi.fn>>;
  let sourceImages: { load: ReturnType<typeof vi.fn> };

  const build = (judge: ReturnType<typeof fakeJudge>): VideoGenerationService => {
    repo = {
      create: vi.fn().mockResolvedValue(row()),
      createSuccessor: vi.fn().mockResolvedValue(row({ id: 'gen-2' })),
      findById: vi.fn().mockResolvedValue(row({ status: VideoGenerationStatus.FAILED })),
      markStarting: vi.fn().mockResolvedValue(true),
      advance: vi.fn().mockResolvedValue(true),
      setOperation: vi.fn(),
      setReservation: vi.fn(),
      addOutputAsset: vi.fn().mockResolvedValue(undefined),
      complete: vi.fn().mockResolvedValue(true),
      fail: vi.fn().mockResolvedValue(true),
      cancelIfActive: vi.fn().mockResolvedValue(true),
      isCancelled: vi.fn().mockResolvedValue(false),
      linkAssistantMessage: vi.fn().mockResolvedValue(1),
    };
    execution = {
      execute: vi.fn().mockResolvedValue(RESULT),
      settle: vi.fn().mockResolvedValue(undefined),
      releaseUnpersisted: vi.fn().mockResolvedValue(undefined),
    };
    sourceImages = { load: vi.fn().mockResolvedValue({ base64: 'QUJD', mimeType: 'image/png' }) };
    const { registry, limits } = makeVideoLimits();
    return new VideoGenerationService(
      repo as never,
      execution as never,
      { assertCanFilm: vi.fn().mockResolvedValue(undefined) } as never,
      sourceImages as never,
      registry,
      limits,
      new ContentSafetyService(judge, safetySettingsStub(), new ContentSafetyMetricsService()),
      clipSettings(),
    );
  };

  it('refuses a clip with 422 before any row, hold or vendor call', async () => {
    const service = build(fakeJudge(refusing));

    await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
      code: 'CONTENT_NOT_ALLOWED',
    });
    await flush();

    expect(repo['create']).not.toHaveBeenCalled();
    expect(execution['execute']).not.toHaveBeenCalled();
  });

  it('hands the start picture of an image-to-video clip to the judge', async () => {
    const judge = fakeJudge(refusing);
    const service = build(judge);

    await expect(
      service.enqueueGeneration({ ...dto, sourceFileId: 'img-1' }),
    ).rejects.toMatchObject({ code: 'CONTENT_NOT_ALLOWED' });

    expect(sourceImages.load).toHaveBeenCalledWith('img-1', 'user-1');
    expect(judge.judge.mock.calls[0]?.[0].pictures).toEqual([
      { base64: 'QUJD', mimeType: 'image/png' },
    ]);
  });

  it('leaves an allowed clip as it was: one row, one job', async () => {
    const service = build(fakeJudge());

    await service.enqueueGeneration(dto);
    await flush();

    expect(repo['create']).toHaveBeenCalledTimes(1);
    expect(execution['execute']).toHaveBeenCalledTimes(1);
  });

  it('refuses a clip with 503 and no charge when the judge cannot answer', async () => {
    const service = build(fakeJudge(silent));

    await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
      code: 'CONTENT_CHECK_UNAVAILABLE',
    });
    await flush();

    expect(repo['create']).not.toHaveBeenCalled();
    expect(execution['execute']).not.toHaveBeenCalled();
  });

  it('checks again on a retry, and a refusal leaves no successor row', async () => {
    const judge = fakeJudge(refusing);
    const service = build(judge);

    await expect(service.retryGenerationForUser('gen-1', 'user-1')).rejects.toMatchObject({
      code: 'CONTENT_NOT_ALLOWED',
    });

    expect(repo['createSuccessor']).not.toHaveBeenCalled();
    expect(execution['execute']).not.toHaveBeenCalled();
  });

  it('does not pay the judge twice for the same clip request', async () => {
    const judge = fakeJudge();
    const service = build(judge);

    await service.enqueueGeneration(dto);
    await service.enqueueGeneration(dto);
    await flush();

    expect(judge.judge).toHaveBeenCalledTimes(1);
  });
});
