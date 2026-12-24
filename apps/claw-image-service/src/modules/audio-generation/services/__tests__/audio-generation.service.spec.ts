import { vi } from 'vitest';

import {
  fakeJudge,
  NEUTRAL_ANSWER,
  safetySettingsStub,
} from '../../../content-safety/__tests__/fixtures/content-safety.fixture';
import { ContentSafetyMetricsService } from '../../../content-safety/services/content-safety-metrics.service';
import { ContentSafetyService } from '../../../content-safety/services/content-safety.service';
import { AudioFailureCode } from '../../../../common/enums';
import { BusinessException } from '../../../../common/errors';
import { AudioGenerationStatus, AudioKind } from '../../../../generated/prisma';
import type { AudioGenerationRecord } from '../../types/audio-generation.types';
import { audioFailure } from '../../utilities/audio-provider-error.utility';
import { AudioGenerationService } from '../audio-generation.service';
import { AudioSettingsService } from '../audio-settings.service';

const row = (over: Partial<AudioGenerationRecord> = {}): AudioGenerationRecord => ({
  id: 'gen-1',
  userId: 'user-1',
  workspaceId: null,
  threadId: 'thread-1',
  messageId: 'msg-1',
  assistantMessageId: null,
  kind: AudioKind.SPEECH,
  prompt: 'Hello there',
  provider: 'AUDIO_OPENAI',
  model: 'tts-1',
  voice: 'alloy',
  answeredProvider: null,
  answeredModel: null,
  answeredVoice: null,
  language: null,
  speed: null,
  style: null,
  instrumental: false,
  format: 'mp3',
  status: AudioGenerationStatus.QUEUED,
  errorCode: null,
  errorMessage: null,
  startedAt: null,
  completedAt: null,
  latencyMs: null,
  supersededById: null,
  paygReservationId: 'res-secret',
  createdAt: new Date('2026-10-31T10:00:00Z'),
  updatedAt: new Date('2026-10-31T10:00:00Z'),
  assets: [],
  ...over,
});

const RESULT = {
  fileId: 'file-1',
  sizeBytes: 100,
  mimeType: 'audio/mpeg',
  durationSeconds: 3,
  latencyMs: 900,
  settlement: { hold: {}, usage: {}, calls: { ttsCharacters: 11 } },
  answered: { provider: 'AUDIO_OPENAI', model: 'tts-1', voice: 'alloy' },
};

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('AudioGenerationService', () => {
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let execution: Record<string, ReturnType<typeof vi.fn>>;
  let planGate: { assertCanGenerate: ReturnType<typeof vi.fn> };
  let service: AudioGenerationService;
  let safety: { assertAllowed: ReturnType<typeof vi.fn> };
  const serviceWith = (saved: Record<string, unknown> | undefined): AudioGenerationService =>
    new AudioGenerationService(
      repo as never,
      execution as never,
      planGate as never,
      new AudioSettingsService(
        saved === undefined
          ? undefined
          : ({ readMediaSetting: (key: string) => saved[key] } as never),
      ),
      safety as never,
    );

  const dto = {
    userId: 'user-1',
    kind: 'SPEECH' as const,
    provider: 'AUDIO_OPENAI',
    model: 'tts-1',
    prompt: 'Hello there',
    threadId: 'thread-1',
    messageId: 'msg-1',
  };

  beforeEach(() => {
    repo = {
      create: vi.fn().mockResolvedValue(row()),
      createSuccessor: vi.fn(),
      findById: vi.fn(),
      markRunning: vi.fn().mockResolvedValue(true),
      setReservation: vi.fn(),
      addOutputAsset: vi.fn().mockResolvedValue(undefined),
      complete: vi.fn().mockResolvedValue(true),
      fail: vi.fn().mockResolvedValue(true),
      cancelIfActive: vi.fn().mockResolvedValue(true),
      isCancelled: vi.fn().mockResolvedValue(false),
    };
    execution = {
      execute: vi.fn().mockResolvedValue(RESULT),
      settle: vi.fn().mockResolvedValue(undefined),
      releaseUnpersisted: vi.fn().mockResolvedValue(undefined),
    };
    planGate = { assertCanGenerate: vi.fn().mockResolvedValue(undefined) };
    safety = { assertAllowed: vi.fn().mockResolvedValue(undefined) };
    service = serviceWith(undefined);
  });

  describe('enqueueGeneration', () => {
    it('checks the plan BEFORE any row is written, fills defaults, then returns at once', async () => {
      const record = await service.enqueueGeneration(dto);

      expect(planGate.assertCanGenerate).toHaveBeenCalledWith('user-1');
      expect(planGate.assertCanGenerate.mock.invocationCallOrder[0]).toBeLessThan(
        repo['create']!.mock.invocationCallOrder[0]!,
      );
      expect(repo['create']).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'SPEECH', model: 'tts-1', voice: 'alloy', format: 'mp3' }),
      );
      expect(record.id).toBe('gen-1');
      await flush();
    });

    it('replaces a voice the provider does not offer (a style word like "calm") with its default', async () => {
      await service.enqueueGeneration({ ...dto, voice: 'calm' });

      expect(repo['create']).toHaveBeenCalledWith(expect.objectContaining({ voice: 'alloy' }));
      await flush();
    });

    it('keeps a voice the provider does offer', async () => {
      await service.enqueueGeneration({ ...dto, voice: 'nova' });

      expect(repo['create']).toHaveBeenCalledWith(expect.objectContaining({ voice: 'nova' }));
      await flush();
    });

    it('defaults music to Lyria 4 and stores no voice', async () => {
      await service.enqueueGeneration({
        ...dto,
        kind: 'MUSIC',
        provider: 'AUDIO_GEMINI',
        model: undefined,
        voice: 'alloy',
        style: 'lofi',
        instrumental: true,
      });

      expect(repo['create']).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'MUSIC',
          provider: 'AUDIO_GEMINI',
          model: 'lyria-4',
          voice: null,
          style: 'lofi',
          instrumental: true,
        }),
      );
      await flush();
    });

    it('takes the music model the admin saved, and runs AUDIO_AUTO music on Gemini', async () => {
      service = serviceWith({ 'media.music.firstModel': 'lyria-5' });

      await service.enqueueGeneration({
        ...dto,
        kind: 'MUSIC',
        provider: 'AUDIO_AUTO',
        model: 'auto',
      });

      expect(repo['create']).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'AUDIO_GEMINI', model: 'lyria-5' }),
      );
      await flush();
    });

    it('keeps the picked voice, the language, the speed and the style on a speech row', async () => {
      await service.enqueueGeneration({
        ...dto,
        provider: 'AUDIO_AUTO',
        model: undefined,
        voice: 'rex',
        language: 'ar-EG',
        speed: 1.25,
        style: 'warm',
        instrumental: true,
      });

      expect(repo['create']).toHaveBeenCalledWith(
        expect.objectContaining({
          provider: 'AUDIO_AUTO',
          model: 'auto',
          voice: 'rex',
          language: 'ar-EG',
          speed: 1.25,
          style: 'warm',
          instrumental: false,
        }),
      );
      await flush();
    });

    it.each([
      ['AUDIO_OPENROUTER', 'elevenlabs/eleven-v4-turbo', 'Brian', 'brian'],
      ['AUDIO_XAI', 'grok-tts', 'rex', 'rex'],
    ])('keeps the voice picked for %s', async (provider, model, voice, stored) => {
      await service.enqueueGeneration({ ...dto, provider, model, voice });

      expect(repo['create']).toHaveBeenCalledWith(expect.objectContaining({ voice: stored }));
      await flush();
    });

    it('refuses a text past the saved limit and a style past the saved limit before any row', async () => {
      service = serviceWith({ 'media.speech.maxLetters': 5, 'media.speech.styleMaxLetters': 3 });

      await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
        code: 'AUDIO_TEXT_TOO_LONG',
        status: 400,
      });
      await expect(
        service.enqueueGeneration({ ...dto, prompt: 'Hi', style: 'warm' }),
      ).rejects.toMatchObject({ code: 'AUDIO_STYLE_TOO_LONG', status: 400 });
      expect(repo['create']).not.toHaveBeenCalled();
      expect(planGate.assertCanGenerate).not.toHaveBeenCalled();
    });

    it('refuses new work when an admin switched speech or music off', async () => {
      service = serviceWith({ 'media.speech.enabled': false });
      await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
        code: 'AUDIO_DISABLED',
        status: 503,
      });

      service = serviceWith({ 'media.enabled': false });
      await expect(
        service.enqueueGeneration({ ...dto, kind: 'MUSIC', provider: 'AUDIO_GEMINI' }),
      ).rejects.toMatchObject({ code: 'AUDIO_DISABLED' });
      expect(repo['create']).not.toHaveBeenCalled();
    });

    it('refuses a locked plan without writing a row', async () => {
      planGate.assertCanGenerate.mockRejectedValue(
        new BusinessException('locked', 'IMAGE_PLAN_FEATURE_DISABLED', 403),
      );

      await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
        code: 'IMAGE_PLAN_FEATURE_DISABLED',
      });
      expect(repo['create']).not.toHaveBeenCalled();
    });

    it('sends a speech request that names no provider model down the speech list', async () => {
      await service.enqueueGeneration({ ...dto, provider: 'AUDIO_AUTO', model: undefined });

      expect(repo['create']).toHaveBeenCalledWith(
        expect.objectContaining({ provider: 'AUDIO_AUTO', model: 'auto' }),
      );
    });

    it('has no default OpenAI model, so a bare OpenAI request is refused', async () => {
      await expect(service.enqueueGeneration({ ...dto, model: undefined })).rejects.toMatchObject({
        code: 'UNSUPPORTED_AUDIO_PROVIDER',
      });
    });

    it('refuses an unknown provider and music on OpenAI', async () => {
      await expect(
        service.enqueueGeneration({ ...dto, provider: 'AUDIO_UNKNOWN' }),
      ).rejects.toMatchObject({
        code: 'UNSUPPORTED_AUDIO_PROVIDER',
      });
      await expect(
        service.enqueueGeneration({ ...dto, kind: 'MUSIC', model: undefined }),
      ).rejects.toMatchObject({
        code: 'UNSUPPORTED_AUDIO_PROVIDER',
      });
      expect(repo['create']).not.toHaveBeenCalled();
    });
  });

  describe('the background job', () => {
    it('stores the asset, completes, then settles the hold', async () => {
      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['addOutputAsset']).toHaveBeenCalledWith(
        expect.objectContaining({
          storageKey: 'file-1',
          mimeType: 'audio/mpeg',
          durationSeconds: 3,
        }),
      );
      expect(execution['settle']).toHaveBeenCalledWith(RESULT.settlement);
      expect(repo['complete']!.mock.invocationCallOrder[0]).toBeLessThan(
        execution['settle']!.mock.invocationCallOrder[0]!,
      );
    });

    it('writes who really answered on the row it completes', async () => {
      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['complete']).toHaveBeenCalledWith('gen-1', 900, RESULT.answered);
    });

    it('hands the options of the row to the execution, so a retry repeats them', async () => {
      repo['create']!.mockResolvedValue(
        row({ language: 'ar-EG', speed: 1.1, style: 'warm', instrumental: true }),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['execute']).toHaveBeenCalledWith(
        expect.objectContaining({
          language: 'ar-EG',
          speed: 1.1,
          style: 'warm',
          instrumental: true,
        }),
      );
    });

    it('gives the hold back and fails the row when the finished audio cannot be written down', async () => {
      repo['addOutputAsset']!.mockRejectedValue(new Error('db down'));

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['releaseUnpersisted']).toHaveBeenCalledWith(RESULT.settlement);
      expect(execution['settle']).not.toHaveBeenCalled();
      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        AudioFailureCode.PROVIDER_FAILURE,
        expect.any(String),
      );
    });

    it('settles once, never releases, when a cancel won the race after the vendor made the audio', async () => {
      repo['complete']!.mockResolvedValue(false);

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['settle']).toHaveBeenCalledTimes(1);
      expect(execution['settle']).toHaveBeenCalledWith(RESULT.settlement);
      expect(execution['releaseUnpersisted']).not.toHaveBeenCalled();
    });

    it('records a provider failure with its code and the fixed sentence', async () => {
      execution['execute']!.mockRejectedValue(
        audioFailure(AudioFailureCode.CONTENT_REJECTED, 'secret detail'),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        AudioFailureCode.CONTENT_REJECTED,
        expect.not.stringContaining('secret detail'),
      );
    });

    it('records a timeout as TIMED_OUT', async () => {
      execution['execute']!.mockRejectedValue(audioFailure(AudioFailureCode.GENERATION_TIMED_OUT));

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'TIMED_OUT',
        AudioFailureCode.GENERATION_TIMED_OUT,
        expect.any(String),
      );
    });

    it('records a credit refusal with the credit sentence', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('x', 'PAYG_CREDIT_EXHAUSTED', 402),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        'PAYG_CREDIT_EXHAUSTED',
        expect.stringContaining('credit'),
      );
    });

    it('keeps a monthly plan limit refusal and never says to add credit or try again', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('x', 'PROVIDER_COST_BUDGET_EXCEEDED', 402),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).toHaveBeenCalledWith(
        'gen-1',
        'FAILED',
        'PROVIDER_COST_BUDGET_EXCEEDED',
        "You have reached this month's usage limit of your plan.",
      );
    });

    it('writes nothing for a user cancel', async () => {
      execution['execute']!.mockRejectedValue(
        new BusinessException('c', 'AUDIO_GENERATION_CANCELLED', 409),
      );

      await service.enqueueGeneration(dto);
      await flush();

      expect(repo['fail']).not.toHaveBeenCalled();
    });

    it('does nothing when the row is no longer QUEUED', async () => {
      repo['markRunning']!.mockResolvedValue(false);

      await service.enqueueGeneration(dto);
      await flush();

      expect(execution['execute']).not.toHaveBeenCalled();
    });
  });

  describe('reads and owner routes', () => {
    it('returns the internal contract shape with an asset', async () => {
      repo['findById']!.mockResolvedValue(
        row({
          status: AudioGenerationStatus.COMPLETED,
          assets: [
            {
              id: 'a1',
              generationId: 'gen-1',
              storageKey: 'file-1',
              url: '/api/v1/files/download/file-1',
              downloadUrl: '/api/v1/files/download/file-1',
              mimeType: 'audio/mpeg',
              sizeBytes: 100,
              durationSeconds: 3,
            },
          ],
        }),
      );

      const view = await service.getInternalById('gen-1');

      expect(view).toEqual({
        id: 'gen-1',
        status: 'COMPLETED',
        assetUrl: '/api/v1/files/download/file-1',
        mimeType: 'audio/mpeg',
        durationSec: 3,
        provider: 'AUDIO_OPENAI',
        model: 'tts-1',
        voice: 'alloy',
        kind: 'SPEECH',
      });
    });

    it('shows the vendor, model and voice that answered, not the AUDIO_AUTO the user asked for', async () => {
      repo['findById']!.mockResolvedValue(
        row({
          provider: 'AUDIO_AUTO',
          model: 'auto',
          voice: 'Puck',
          answeredProvider: 'AUDIO_XAI',
          answeredModel: 'grok-tts',
          answeredVoice: 'eve',
        }),
      );

      expect(await service.getInternalById('gen-1')).toMatchObject({
        provider: 'AUDIO_XAI',
        model: 'grok-tts',
        voice: 'eve',
      });
    });

    it('carries errorCode and errorMessage on a failure and never the reservation id', async () => {
      repo['findById']!.mockResolvedValue(
        row({
          status: AudioGenerationStatus.FAILED,
          errorCode: 'AUDIO_PROVIDER_FAILURE',
          errorMessage: 'msg',
        }),
      );

      const view = await service.getInternalById('gen-1');

      expect(view).toMatchObject({ errorCode: 'AUDIO_PROVIDER_FAILURE', errorMessage: 'msg' });
      expect(JSON.stringify(view)).not.toContain('res-secret');
    });

    it('404s a missing id and hides a stranger behind the same 404', async () => {
      repo['findById']!.mockResolvedValue(null);
      await expect(service.getInternalById('x')).rejects.toMatchObject({
        code: 'ENTITY_NOT_FOUND',
      });

      repo['findById']!.mockResolvedValue(row({ userId: 'someone-else' }));
      await expect(service.getWithLatestForUser('gen-1', 'user-1')).rejects.toMatchObject({
        code: 'ENTITY_NOT_FOUND',
      });
    });

    it('follows the retry chain to the latest row', async () => {
      repo['findById']!.mockResolvedValueOnce(
        row({ status: AudioGenerationStatus.FAILED, supersededById: 'gen-2' }),
      ).mockResolvedValueOnce(row({ id: 'gen-2', status: AudioGenerationStatus.COMPLETED }));

      const view = await service.getWithLatestForUser('gen-1', 'user-1');

      expect(view.latest.id).toBe('gen-2');
      expect(view.id).toBe('gen-1');
    });

    it('gives the owner the stored file of the sound that was made, once it was', async () => {
      const done = row({
        id: 'gen-2',
        status: AudioGenerationStatus.COMPLETED,
        assets: [
          {
            id: 'a1',
            generationId: 'gen-2',
            storageKey: 'file-2',
            url: '/api/v1/files/download/file-2',
            downloadUrl: '/api/v1/files/download/file-2',
            mimeType: 'audio/mpeg',
            sizeBytes: 5,
            durationSeconds: 3,
          },
        ],
      });
      repo['findById']!.mockResolvedValueOnce(row());
      expect(await service.getStoredFileForUser('gen-1', 'user-1')).toEqual({ fileId: null });

      repo['findById']!.mockResolvedValueOnce(
        row({ status: AudioGenerationStatus.FAILED, supersededById: 'gen-2' }),
      ).mockResolvedValueOnce(done);
      expect(await service.getStoredFileForUser('gen-1', 'user-1')).toEqual({ fileId: 'file-2' });

      repo['findById']!.mockResolvedValue(done);
      await expect(service.getStoredFileForUser('gen-2', 'stranger')).rejects.toMatchObject({
        code: 'ENTITY_NOT_FOUND',
      });
    });

    it('cancels idempotently and reports the row status', async () => {
      repo['findById']!.mockResolvedValue(row({ status: AudioGenerationStatus.CANCELLED }));
      repo['cancelIfActive']!.mockResolvedValue(false);

      expect(await service.cancelGenerationForUser('gen-1', 'user-1')).toEqual({
        id: 'gen-1',
        status: 'CANCELLED',
        cancelled: false,
      });
    });

    it('retries only the latest failed row, behind the plan gate', async () => {
      repo['findById']!.mockResolvedValue(row({ status: AudioGenerationStatus.FAILED }));
      repo['createSuccessor']!.mockResolvedValue(row({ id: 'gen-2' }));

      const successor = await service.retryGenerationForUser('gen-1', 'user-1');

      expect(planGate.assertCanGenerate).toHaveBeenCalledWith('user-1');
      expect(repo['createSuccessor']).toHaveBeenCalledWith(
        'gen-1',
        expect.objectContaining({ prompt: 'Hello there' }),
      );
      expect(successor.id).toBe('gen-2');
      await flush();
    });

    it('refuses to retry a completed or already superseded row', async () => {
      repo['findById']!.mockResolvedValue(row({ status: AudioGenerationStatus.COMPLETED }));
      await expect(service.retryGenerationForUser('gen-1', 'user-1')).rejects.toMatchObject({
        code: 'AUDIO_NOT_RETRYABLE',
      });

      repo['findById']!.mockResolvedValue(
        row({ status: AudioGenerationStatus.FAILED, supersededById: 'gen-2' }),
      );
      await expect(service.retryGenerationForUser('gen-1', 'user-1')).rejects.toMatchObject({
        code: 'AUDIO_NOT_RETRYABLE',
      });
    });
  });
});

// Rule 78, item 10: the content gate runs before every voice and music request, over a REAL gate and a fake
// judge. The words are neutral placeholders; the judge returns the verdict.
describe('AudioGenerationService: the content check', () => {
  const refusing = { ...NEUTRAL_ANSWER, realPersonSexual: 1 };
  const silent = { answered: false, reason: 'TIMEOUT' } as const;
  const speech = {
    userId: 'user-1',
    kind: 'SPEECH' as const,
    provider: 'AUDIO_OPENAI',
    model: 'tts-1',
    prompt: 'A lighthouse at dusk',
    style: 'calm and slow',
  };
  const music = {
    ...speech,
    kind: 'MUSIC' as const,
    provider: 'AUDIO_GEMINI',
    model: undefined,
    prompt: 'A quiet song about the sea',
  };
  let repo: Record<string, ReturnType<typeof vi.fn>>;
  let execute: ReturnType<typeof vi.fn>;

  const gated = (judge: ReturnType<typeof fakeJudge>) => {
    const service = new AudioGenerationService(
      repo as never,
      { execute } as never,
      { assertCanGenerate: vi.fn().mockResolvedValue(undefined) } as never,
      new AudioSettingsService(undefined),
      new ContentSafetyService(judge, safetySettingsStub(), new ContentSafetyMetricsService()),
    );
    return { judge, service };
  };

  beforeEach(() => {
    repo = {
      create: vi.fn().mockResolvedValue(row()),
      createSuccessor: vi.fn().mockResolvedValue(row({ id: 'gen-2' })),
      findById: vi.fn().mockResolvedValue(row({ status: AudioGenerationStatus.FAILED })),
      markRunning: vi.fn().mockResolvedValue(false),
    };
    execute = vi.fn();
  });

  it.each([
    ['voice', speech],
    ['music', music],
  ])('refuses %s before any row, hold or vendor call', async (_name, dto) => {
    const { service } = gated(fakeJudge(refusing));

    await expect(service.enqueueGeneration(dto)).rejects.toMatchObject({
      code: 'CONTENT_NOT_ALLOWED',
      status: 422,
    });
    await flush();
    expect(repo['create']).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('refuses with "try again" when the judge does not answer', async () => {
    const { service } = gated(fakeJudge(silent));

    await expect(service.enqueueGeneration(speech)).rejects.toMatchObject({
      code: 'CONTENT_CHECK_UNAVAILABLE',
      status: 503,
    });
    expect(repo['create']).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('reads the words and the style, once, and lets an allowed request through', async () => {
    const { judge, service } = gated(fakeJudge());

    await service.enqueueGeneration(speech);
    await service.enqueueGeneration(speech);

    expect(judge.judge).toHaveBeenCalledTimes(1);
    expect(judge.judge).toHaveBeenCalledWith(
      expect.objectContaining({ texts: [speech.prompt, speech.style], pictures: [] }),
    );
    expect(repo['create']).toHaveBeenCalledTimes(2);
  });

  it('checks a retry again, before the successor row', async () => {
    const { service } = gated(fakeJudge(refusing));

    await expect(service.retryGenerationForUser('gen-1', 'user-1')).rejects.toMatchObject({
      code: 'CONTENT_NOT_ALLOWED',
    });
    expect(repo['createSuccessor']).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
});
