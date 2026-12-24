import { VideoFailureCode } from '../../../../common/enums';
import { BusinessException } from '../../../../common/errors';
import { VideoAssetRole, VideoGenerationStatus } from '../../../../generated/prisma';
import { generateVideoSchema } from '../../dto/generate-video.dto';
import {
  VIDEO_FAILURE_MESSAGES,
  videoFailureMessage,
} from '../../constants/video-failure.constants';
import {
  isActiveVideoStatus,
  isVideoCancelledError,
  videoCancelled,
} from '../video-cancel.utility';
import { meteredVideoModelKey, videoPriceKey } from '../video-price-key.utility';
import {
  storedVideoFailureMessage,
  toVideoProviderException,
  videoFailure,
  videoFailureCodeOf,
  videoRejectionReason,
} from '../video-provider-error.utility';
import { abandonedVideoHold, videoSettlement } from '../video-settlement.utility';
import { toVideoView } from '../video-view.utility';

describe('videoPriceKey', () => {
  it('meters the bare model id, whichever spelling the catalog used', () => {
    expect(videoPriceKey('models/veo-3.1-generate-preview')).toBe('veo-3.1-generate-preview');
    expect(videoPriceKey(' grok-imagine-video ')).toBe('grok-imagine-video');
  });
});

describe('videoSettlement', () => {
  const hold = {
    metered: true,
    reservationId: 'r',
    heldMicroUsd: 1,
    maxOutputTokens: 1,
    clamped: false,
    availableAfterMicroUsd: 0,
    reason: null,
  };

  it('settles on whole seconds, never tokens, and never negative', () => {
    expect(videoSettlement(hold, 4.9).calls).toEqual({ toolCalls: 0, videoSeconds: 4 });
    expect(videoSettlement(hold, -3).calls.videoSeconds).toBe(0);
    expect(videoSettlement(hold, 4).usage).toEqual({
      promptTokens: 0,
      completionTokens: 0,
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    });
  });

  it('rebuilds a releasable hold from nothing but its id', () => {
    expect(abandonedVideoHold('res-9')).toMatchObject({ metered: true, reservationId: 'res-9' });
  });
});

describe('cancel helpers', () => {
  it('knows which statuses can still be cancelled', () => {
    expect(isActiveVideoStatus(VideoGenerationStatus.GENERATING)).toBe(true);
    expect(isActiveVideoStatus(VideoGenerationStatus.COMPLETED)).toBe(false);
    expect(isActiveVideoStatus(VideoGenerationStatus.CANCELLED)).toBe(false);
  });

  it('recognises its own cancel exception and nothing else', () => {
    expect(isVideoCancelledError(videoCancelled())).toBe(true);
    expect(isVideoCancelledError(new Error('x'))).toBe(false);
  });
});

describe('failure vocabulary', () => {
  it('has a fixed sentence for every code, and never leaks provider text', () => {
    for (const code of Object.values(VideoFailureCode)) {
      expect(VIDEO_FAILURE_MESSAGES.get(code)).toBeTruthy();
    }
    const error = toVideoProviderException(
      { response: { status: 400, data: { error: { message: 'secret prompt text' } } } },
      'Gemini',
    );
    expect(videoFailureMessage(videoFailureCodeOf(error) as VideoFailureCode)).not.toContain(
      'secret',
    );
  });

  it('keeps an existing exception and builds its own with the fixed sentence', () => {
    const own = videoFailure(VideoFailureCode.STORAGE_FAILED, 'disk');
    expect(toVideoProviderException(own, 'x')).toBe(own);
    expect(own.message).toContain('could not be saved');
    expect(videoFailureCodeOf(new Error('x'))).toBe(VideoFailureCode.PROVIDER_FAILURE);
    expect(videoFailureCodeOf(new BusinessException('m', 'CUSTOM'))).toBe('CUSTOM');
  });

  it('reads an out-of-credit 403 as quota, not as a bad key', () => {
    const error = toVideoProviderException(
      {
        response: {
          status: 403,
          data: {
            code: 'permission-denied',
            error:
              'Your team has either used all available credits or reached its monthly spending limit.',
          },
        },
      },
      'xAI',
    );

    expect(error.code).toBe(VideoFailureCode.PROVIDER_CREDITS_DEPLETED);
    expect(
      toVideoProviderException({ response: { status: 403, data: { error: 'forbidden' } } }, 'xAI')
        .code,
    ).toBe(VideoFailureCode.PROVIDER_AUTH_FAILED);
  });

  it('reads Gemini 402 "prepayment credits are depleted" as a depleted balance, with a specific sentence', () => {
    const error = toVideoProviderException(
      {
        response: {
          status: 402,
          data: {
            error: {
              message:
                'Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.',
            },
          },
        },
      },
      'Gemini',
    );

    expect(error.code).toBe(VideoFailureCode.PROVIDER_CREDITS_DEPLETED);
    expect(videoFailureMessage(error.code as VideoFailureCode)).toContain('no prepaid credit');
  });

  it('keeps a plain 402 or 429 with no balance wording as a quota refusal', () => {
    for (const status of [402, 429]) {
      expect(
        toVideoProviderException(
          { response: { status, data: { error: { message: 'slow down' } } } },
          'Gemini',
        ).code,
      ).toBe(VideoFailureCode.PROVIDER_QUOTA_EXCEEDED);
    }
  });

  it('classifies transport errors as unavailable and a policy block as content rejected', () => {
    expect(toVideoProviderException({ code: 'ETIMEDOUT' }, 'x')).toMatchObject({
      code: VideoFailureCode.PROVIDER_UNAVAILABLE,
    });
    expect(
      toVideoProviderException(
        { response: { status: 400, data: { message: 'blocked by safety' } } },
        'x',
      ),
    ).toMatchObject({ code: VideoFailureCode.CONTENT_REJECTED });
  });
});

describe('generateVideoSchema', () => {
  const valid = {
    prompt: 'A lighthouse at dusk',
    provider: 'VIDEO_GEMINI',
    model: 'veo-3.1-fast-generate-preview',
    userId: 'user-1',
  };

  it('leaves the length to the admin default and films a landscape manual clip', () => {
    const parsed = generateVideoSchema.parse(valid);
    expect(parsed.durationSeconds).toBeUndefined();
    expect(parsed).toMatchObject({
      aspectRatio: '16:9',
      isAutoMode: false,
    });
  });

  it.each([
    ['an unsupported provider', { provider: 'VIDEO_OPENAI' }],
    ['a clip of no length', { durationSeconds: 0 }],
    ['a clip longer than a day', { durationSeconds: 86_401 }],
    ['a fractional length', { durationSeconds: 4.5 }],
    ['an unknown aspect ratio', { aspectRatio: '4:3' }],
    ['an empty prompt', { prompt: '   ' }],
    ['a prompt over 4000 characters', { prompt: 'x'.repeat(4_001) }],
  ])('rejects %s', (_label, override) => {
    expect(generateVideoSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe('toVideoView', () => {
  it('flattens the clip and drops the fields that are ours alone', () => {
    const view = toVideoView({
      id: 'g',
      userId: 'u',
      threadId: null,
      userMessageId: null,
      assistantMessageId: null,
      prompt: 'p',
      originalPrompt: null,
      provider: 'VIDEO_GROK',
      model: 'm',
      durationSeconds: 4,
      aspectRatio: '16:9',
      heightPixels: null,
      isAutoMode: false,
      sourceFileId: 'img-1',
      status: VideoGenerationStatus.COMPLETED,
      errorCode: null,
      errorMessage: null,
      providerOperationId: 'op',
      startedAt: null,
      completedAt: null,
      latencyMs: null,
      supersededById: null,
      paygReservationId: 'res',
      createdAt: new Date(0),
      updatedAt: new Date(0),
      assets: [
        {
          id: 'a',
          generationId: 'g',
          storageKey: 'file-1',
          url: '/u',
          downloadUrl: '/d',
          mimeType: 'video/mp4',
          sizeBytes: 7,
          durationSeconds: 4,
          role: VideoAssetRole.OUTPUT,
        },
      ],
    });

    expect(view.asset).toEqual({
      id: 'a',
      url: '/u',
      downloadUrl: '/d',
      mimeType: 'video/mp4',
      sizeBytes: 7,
    });
    // The source image id is shown: it is the user's own file.
    expect(view.sourceFileId).toBe('img-1');
    expect(Object.keys(view)).not.toEqual(
      expect.arrayContaining(['userId', 'providerOperationId', 'paygReservationId', 'assets']),
    );
  });
});

describe('provider reason on a stored failure', () => {
  it('names the real reason for a generic rejection, with keys redacted and length capped', () => {
    const error = new BusinessException(
      "Gemini video generation failed: `inlineData` isn't supported key=AIzaSyA1234567890abcdefgh",
      VideoFailureCode.PROVIDER_REJECTED,
      502,
    );
    const message = storedVideoFailureMessage(VideoFailureCode.PROVIDER_REJECTED, error);
    expect(message).toContain("Provider said: `inlineData` isn't supported");
    expect(message).not.toContain('AIza');
    expect(videoRejectionReason(new Error('x'.repeat(500)))?.length).toBe(200);
  });

  it('unwraps a poll-time detail and keeps fixed sentences for other codes', () => {
    const polled = videoFailure(VideoFailureCode.PROVIDER_REJECTED, 'resolution not allowed');
    expect(storedVideoFailureMessage(VideoFailureCode.PROVIDER_REJECTED, polled)).toBe(
      `${videoFailureMessage(VideoFailureCode.PROVIDER_REJECTED)} Provider said: resolution not allowed`,
    );
    expect(
      storedVideoFailureMessage(
        VideoFailureCode.PROVIDER_CREDITS_DEPLETED,
        new Error('402 prepayment'),
      ),
    ).toBe(videoFailureMessage(VideoFailureCode.PROVIDER_CREDITS_DEPLETED));
  });
});

describe('meteredVideoModelKey', () => {
  it('meters each seeded video model on its own row', () => {
    for (const id of [
      'veo-3.1-lite-generate-preview',
      'veo-3.1-fast-generate-preview',
      'veo-3.1-generate-preview',
      'grok-imagine-video',
      'grok-imagine-video-1.5',
    ]) {
      expect(meteredVideoModelKey(id)).toBe(id);
    }
    expect(meteredVideoModelKey('models/veo-3.1-fast-generate-preview')).toBe(
      'veo-3.1-fast-generate-preview',
    );
  });

  it('meters an unseeded Veo id on the dearest Veo row', () => {
    expect(meteredVideoModelKey('veo-3.1-generate')).toBe('veo-3.1-generate-preview');
    expect(meteredVideoModelKey('models/veo-4.0-generate-001')).toBe('veo-3.1-generate-preview');
  });

  it('keeps the flat Omni 1.1 row, and meters any other Omni id on its dearest size', () => {
    expect(meteredVideoModelKey('models/gemini-omni-1.1-flash')).toBe('gemini-omni-1.1-flash');
    expect(meteredVideoModelKey('gemini-omni-2', 720)).toBe('gemini-omni-1.2-flash@2160p');
  });

  it('meters an unseeded Grok video id on the dearest Grok video row', () => {
    expect(meteredVideoModelKey('grok-imagine-video-2')).toBe('grok-imagine-video-1.5@1080p');
    expect(meteredVideoModelKey('grok-imagine-video-2', 480)).toBe('grok-imagine-video-1.5@1080p');
  });

  it('leaves a truly unknown id unchanged so the wallet refuses it', () => {
    expect(meteredVideoModelKey('sora-2')).toBe('sora-2');
  });
});
