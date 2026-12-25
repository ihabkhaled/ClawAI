// Multimodal batch 4 — PAYG metering of audio transcription.
//
// Runs the REAL TranscriptionManager, TranscriptionMeterManager and PaygMeter;
// only `fetch` (the auth-service credit wire) and the provider adapters are
// stubbed. So what is asserted is the exact reserve / finalize / release body
// auth-service would receive — surface, requestId, units — not a mock's view.

import { CachedSettingsReader } from '@claw/shared-settings';
import { TranscriptionTrialGateManager } from '../transcription-trial-gate.manager';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { PaygMeter } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { BillingErrorCode, EventPattern, PaygSurface } from '@claw/shared-types';
import { TranscriptionManager } from '../transcription.manager';
import { TranscriptionMeterManager } from '../transcription-meter.manager';
import { TranscriptionCostManager } from '../transcription-cost.manager';
import { TranscriptionRateClient } from '../../clients/transcription-rate.client';
import { TranscriptionPlatformCostRepository } from '../../repositories/transcription-platform-cost.repository';
import { FileMediaMetricsService } from '../../../metrics/services/file-media-metrics.service';
import { FilesRepository } from '../../repositories/files.repository';
import { TranscriptionCapabilityClient } from '../../clients/transcription-capability.client';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import { DerivedTranscriptionStatus } from '../../../../common/enums';
import { transcribeWithGemini } from '../../adapters/gemini-transcription.adapter';
import { transcribeWithGeminiTranscribe } from '../../adapters/gemini-transcribe.adapter';
import { transcribeWithOpenAi } from '../../adapters/openai-transcription.adapter';
import {
  TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE,
  TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
} from '../../constants/transcription-payg.constants';
import { probeAudioSeconds } from '../../utilities/audio-duration.utility';
import { normalizeSpeechBytes } from '../../utilities/stt-normalize.utility';
import { TRANSCRIPTION_PROVIDER_FAILED_MESSAGE } from '../../constants/transcription.constants';

vi.mock('../../adapters/gemini-transcription.adapter', () => ({
  transcribeWithGemini: vi.fn(),
}));
vi.mock('../../adapters/openai-transcription.adapter', () => ({
  transcribeWithOpenAi: vi.fn(),
}));
vi.mock('../../adapters/gemini-transcribe.adapter', () => ({
  transcribeWithGeminiTranscribe: vi.fn(),
}));

vi.mock('../../utilities/audio-duration.utility', () => ({
  probeAudioSeconds: vi.fn(),
}));

// Nothing is converted unless a test says so (the real one runs ffmpeg).
vi.mock('../../utilities/stt-normalize.utility', () => ({
  normalizeSpeechBytes: vi.fn().mockResolvedValue(null),
}));

const mockedProbe = vi.mocked(probeAudioSeconds);
const mockedNormalize = vi.mocked(normalizeSpeechBytes);
const mockedGemini = vi.mocked(transcribeWithGemini);
const mockedOpenAi = vi.mocked(transcribeWithOpenAi);
const mockedGeminiTranscribe = vi.mocked(transcribeWithGeminiTranscribe);

const AUDIO_PLACEHOLDER = '[Audio file: memo.webm]';
// 2,048 bytes at the 1,000 B/s floor → a worst case of ceil(2.048) = 3 s.
const SIZE_BYTES = 2048;
const RESERVED_SECONDS = 3;

const GEMINI = { provider: 'GEMINI', model: 'gemini-2.5-flash' };
const OPENAI = { provider: 'OPENAI', model: 'gpt-4o-audio' };
const GROQ = { provider: 'GROQ', model: 'whisper-large-v3-turbo' };
const GEMINI_TRANSCRIBE = { provider: 'GEMINI', model: 'gemini-transcribe-1' };

const buildFile = (overrides: Partial<File> = {}): File => ({
  id: 'file-1',
  userId: 'uploader-1',
  filename: 'memo.webm',
  mimeType: 'audio/webm',
  sizeBytes: SIZE_BYTES,
  storagePath: '/data/uploads/memo.webm',
  content: Buffer.from('fake-audio').toString('base64'),
  extractedText: AUDIO_PLACEHOLDER,
  extractionError: null,
  ingestionStatus: FileIngestionStatus.COMPLETED,
  retentionExpiresAt: null,
  parentFileId: null,
  archivePath: null,
  isExtracted: false,
  extractionMetadata: null,
  purpose: 'LIBRARY',
  provenance: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const heldReply = (maxOutputTokens: number, clamped = false): unknown => ({
  metered: true,
  reservationId: 'res-1',
  maxOutputTokens,
  clamped,
  heldMicroUsd: 300,
  availableAfterMicroUsd: 9_700,
});

interface WireCall {
  path: string;
  body: Record<string, unknown>;
}

interface Harness {
  manager: TranscriptionManager;
  files: { findById: Mock; saveExtractionResult: Mock };
  rabbit: { publish: Mock; subscribe: Mock };
  capability: { findCapableModels: Mock; fetchConnectorConfig: Mock };
  fetchMock: Mock;
  wire: () => WireCall[];
}

const buildHarness = async (
  file: File,
  candidates: { provider: string; model: string }[],
  reserveReply: () => Promise<Response>,
): Promise<Harness> => {
  const files = {
    findById: vi.fn().mockResolvedValue(file),
    saveExtractionResult: vi.fn().mockResolvedValue(file),
  };
  const rabbit = {
    publish: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn().mockResolvedValue(undefined),
  };
  const capability = {
    findCapableModels: vi.fn().mockResolvedValue(candidates),
    fetchConnectorConfig: vi.fn().mockResolvedValue({ apiKey: 'k', baseUrl: null }),
  };
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>((url) =>
    url.endsWith('/reserve') ? reserveReply() : Promise.resolve(jsonResponse(200, {})),
  );
  vi.stubGlobal('fetch', fetchMock);

  const moduleRef = await Test.createTestingModule({
    providers: [
      TranscriptionManager,
      {
        provide: TranscriptionTrialGateManager,
        useValue: { refusalFor: vi.fn().mockResolvedValue(null) },
      },
      TranscriptionMeterManager,
      TranscriptionCostManager,
      { provide: CachedSettingsReader, useValue: createDefaultSettingsReader() },
      {
        provide: TranscriptionRateClient,
        useValue: { findRates: vi.fn().mockResolvedValue(null) },
      },
      { provide: TranscriptionPlatformCostRepository, useValue: { create: vi.fn() } },
      FileMediaMetricsService,
      { provide: FilesRepository, useValue: files },
      { provide: RabbitMQService, useValue: rabbit },
      { provide: TranscriptionCapabilityClient, useValue: capability },
      {
        provide: PaygMeter,
        useValue: new PaygMeter({
          authServiceUrl: 'http://auth-service:4001',
          interServiceToken: 'test-inter-service-token-000000000000',
          // Nothing exempt: the auth REPLY decides metering in these tests.
          exemptProviders: [],
        }),
      },
    ],
  }).compile();

  const wire = (): WireCall[] =>
    fetchMock.mock.calls.map(([url, init]) => ({
      path: url.slice(url.lastIndexOf('/') + 1),
      body: JSON.parse(String(init.body)) as Record<string, unknown>,
    }));

  return {
    manager: moduleRef.get(TranscriptionManager),
    files,
    rabbit,
    capability,
    fetchMock,
    wire,
  };
};

const failedPayload = (h: Harness): Record<string, unknown> => {
  const call = h.rabbit.publish.mock.calls.find(
    (entry) => entry[0] === EventPattern.FILE_TRANSCRIBE_FAILED,
  );
  expect(call).toBeDefined();
  return (call?.[1] ?? {}) as Record<string, unknown>;
};

const paths = (h: Harness): string[] => h.wire().map((c) => c.path);

describe('TranscriptionManager — PAYG metering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The length is read unless a test says ffprobe failed.
    mockedProbe.mockResolvedValue(RESERVED_SECONDS);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('OpenAI: reserves expected seconds on TRANSCRIPTION and finalizes on the measured duration', async () => {
    mockedProbe.mockResolvedValueOnce(RESERVED_SECONDS);
    mockedOpenAi.mockResolvedValue({ text: 'hello there', durationSeconds: 1.4 });
    const h = await buildHarness(buildFile(), [OPENAI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    const [reserve, finalize, ...rest] = h.wire();
    expect(rest).toEqual([]);
    expect(reserve?.path).toBe('reserve');
    expect(reserve?.body).toMatchObject({
      userId: 'uploader-1',
      requestId: 'transcription:file-1:OPENAI',
      provider: 'OPENAI',
      model: 'gpt-transcribe',
      surface: PaygSurface.TRANSCRIPTION,
      // A rerun of stored work (no transcript saved) is paid for once.
      oncePerRequestId: true,
      promptTokens: 0,
      requestedMaxOutputTokens: 1,
      audioSeconds: RESERVED_SECONDS,
    });
    expect(finalize?.path).toBe('finalize');
    // 1.4 s measured → 2 whole seconds; zero tokens, the unit carries the charge.
    expect(finalize?.body).toMatchObject({
      reservationId: 'res-1',
      audioSeconds: 2,
      usage: { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
    });
    expect(h.files.saveExtractionResult).toHaveBeenCalledWith(
      'file-1',
      expect.objectContaining({ extractedText: 'hello there', extractionError: null }),
    );
  });

  it('OpenAI: settles on the probed seconds when verbose_json omits the duration', async () => {
    mockedProbe.mockResolvedValueOnce(RESERVED_SECONDS);
    mockedOpenAi.mockResolvedValue({ text: 'hello there' });
    const h = await buildHarness(buildFile(), [OPENAI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(h.wire()[1]?.body).toMatchObject({ audioSeconds: RESERVED_SECONDS });
  });

  it('OpenAI gpt-transcribe: holds and settles on the locally probed seconds (no duration returned)', async () => {
    mockedProbe.mockResolvedValueOnce(7);
    mockedOpenAi.mockResolvedValue({ text: 'hello there' });
    const h = await buildHarness(buildFile(), [OPENAI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    const [reserve, finalize] = h.wire();
    expect(reserve?.body).toMatchObject({ model: 'gpt-transcribe', audioSeconds: 7 });
    expect(finalize?.body).toMatchObject({ audioSeconds: 7 });
  });

  it('gemini-transcribe-1: holds and settles per second (a per-minute price), never on tokens', async () => {
    mockedProbe.mockResolvedValueOnce(9);
    mockedGeminiTranscribe.mockResolvedValue({ text: 'hello there' });
    const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    const [reserve, finalize] = h.wire();
    expect(reserve?.body).toMatchObject({
      requestId: 'transcription:file-1:GEMINI',
      provider: 'GEMINI',
      model: 'gemini-transcribe-1',
      promptTokens: 0,
      audioSeconds: 9,
    });
    expect(reserve?.body.audioPromptTokens).toBeUndefined();
    expect(finalize?.body).toMatchObject({
      audioSeconds: 9,
      usage: { promptTokens: 0, completionTokens: 0 },
    });
  });

  describe('the length could not be read (ffprobe failed)', () => {
    beforeEach(() => {
      mockedProbe.mockResolvedValue(undefined);
    });

    // The byte worst case is 3 s: it may size the hold, it is never what the user is charged.
    const WORDS = [
      { startMs: 0, endMs: 1_000, text: 'hello' },
      { startMs: 1_000, endMs: 4_200, text: 'there' },
    ];

    it('gpt-transcribe reports no length, so it is skipped: a token-priced Gemini row answers', async () => {
      mockedGemini.mockResolvedValue({
        text: 'from gemini',
        usage: {
          promptTokens: 110,
          completionTokens: 40,
          cachedPromptTokens: 0,
          reasoningTokens: 0,
        },
      });
      const h = await buildHarness(buildFile(), [OPENAI, GEMINI], () =>
        Promise.resolve(jsonResponse(200, heldReply(700))),
      );

      await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

      expect(mockedOpenAi).not.toHaveBeenCalled();
      expect(paths(h)).toEqual(['reserve', 'finalize']);
      expect(h.wire()[0]?.body).toMatchObject({ provider: 'GEMINI', model: 'gemini-2.5-flash' });
      expect(h.wire()[1]?.body).toMatchObject({
        usage: { promptTokens: 110, completionTokens: 40 },
      });
      expect(h.wire()[1]?.body).not.toHaveProperty('audioSeconds', RESERVED_SECONDS);
    });

    it('only gpt-transcribe left: nobody is called, nothing is held, nothing is charged', async () => {
      const h = await buildHarness(buildFile(), [OPENAI], () =>
        Promise.resolve(jsonResponse(200, heldReply(1))),
      );

      await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

      expect(mockedOpenAi).not.toHaveBeenCalled();
      expect(h.wire()).toEqual([]);
      expect(h.files.saveExtractionResult).toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({ extractionError: expect.any(String) }),
      );
    });

    it('gemini-transcribe-1 settles on the last word end, not on the worst case', async () => {
      mockedGeminiTranscribe.mockResolvedValue({ text: 'hello there', words: WORDS });
      const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE], () =>
        Promise.resolve(jsonResponse(200, heldReply(1))),
      );

      await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

      const [reserve, finalize] = h.wire();
      expect(reserve?.body).toMatchObject({ audioSeconds: RESERVED_SECONDS });
      expect(finalize?.body).toMatchObject({ audioSeconds: 5 });
    });

    it('Groq settles on the duration it reported', async () => {
      mockedOpenAi.mockResolvedValue({ text: 'from groq', durationSeconds: 1.2 });
      const h = await buildHarness(buildFile(), [GROQ], () =>
        Promise.resolve(jsonResponse(200, heldReply(1))),
      );

      await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

      expect(h.wire()[1]?.body).toMatchObject({ audioSeconds: 2 });
    });

    it('an answer that measured nothing is released: the user is not charged the worst case', async () => {
      mockedGeminiTranscribe.mockResolvedValue({ text: 'hello there' });
      const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE], () =>
        Promise.resolve(jsonResponse(200, heldReply(1))),
      );

      await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

      expect(paths(h)).toEqual(['reserve', 'release']);
      expect(h.files.saveExtractionResult).toHaveBeenCalledWith(
        'file-1',
        expect.objectContaining({ extractedText: 'hello there', extractionError: null }),
      );
    });

    it('the converted audio is read when the original could not be', async () => {
      mockedProbe.mockResolvedValueOnce(undefined).mockResolvedValueOnce(6);
      mockedOpenAi.mockResolvedValue({ text: 'hello there' });
      mockedNormalize.mockResolvedValueOnce({ base64: 'Y29udmVydGVk', mimeType: 'audio/wav' });
      const h = await buildHarness(buildFile(), [OPENAI], () =>
        Promise.resolve(jsonResponse(200, heldReply(1))),
      );

      await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

      const [reserve, finalize] = h.wire();
      expect(reserve?.body).toMatchObject({ model: 'gpt-transcribe', audioSeconds: 6 });
      expect(finalize?.body).toMatchObject({ audioSeconds: 6 });
    });
  });

  it('a failed vendor releases its hold and the next one answers: one finalize, one charge', async () => {
    mockedGeminiTranscribe.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 404'), {
        response: { status: 404 },
      }),
    );
    mockedOpenAi.mockResolvedValue({ text: 'from groq', durationSeconds: 4 });
    let n = 0;
    const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE, GROQ, OPENAI], () => {
      n += 1;
      return Promise.resolve(
        jsonResponse(200, { ...(heldReply(1) as object), reservationId: `res-${String(n)}` }),
      );
    });

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(paths(h)).toEqual(['reserve', 'release', 'reserve', 'finalize']);
    const [first, release, second, finalize] = h.wire();
    expect(first?.body.requestId).toBe('transcription:file-1:GEMINI');
    expect(release?.body.reservationId).toBe('res-1');
    expect(second?.body).toMatchObject({
      requestId: 'transcription:file-1:GROQ',
      model: 'whisper-large-v3-turbo',
    });
    expect(finalize?.body).toMatchObject({ reservationId: 'res-2', audioSeconds: 4 });
    expect(mockedOpenAi).toHaveBeenCalledTimes(1);
  });

  it('a vendor with no price is passed over without a hold, and the next priced vendor answers', async () => {
    mockedOpenAi.mockResolvedValue({ text: 'from groq', durationSeconds: 3 });
    let n = 0;
    const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE, GROQ], () => {
      n += 1;
      return Promise.resolve(
        n === 1
          ? jsonResponse(402, { errorCode: BillingErrorCode.PAYG_MODEL_UNPRICED })
          : jsonResponse(200, heldReply(1)),
      );
    });

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGeminiTranscribe).not.toHaveBeenCalled();
    expect(paths(h)).toEqual(['reserve', 'reserve', 'finalize']);
    expect(h.wire()[1]?.body.requestId).toBe('transcription:file-1:GROQ');
    expect(h.files.saveExtractionResult).toHaveBeenCalledWith(
      'file-1',
      expect.objectContaining({ extractedText: 'from groq', extractionError: null }),
    );
  });

  it('every vendor unpriced: no provider is called, nothing is held, the user hears the check could not run', async () => {
    const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE, GROQ, OPENAI], () =>
      Promise.resolve(jsonResponse(402, { errorCode: BillingErrorCode.PAYG_MODEL_UNPRICED })),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGeminiTranscribe).not.toHaveBeenCalled();
    expect(mockedOpenAi).not.toHaveBeenCalled();
    expect(paths(h)).toEqual(['reserve', 'reserve', 'reserve']);
    expect(failedPayload(h).reasonCode).toBe('CREDIT_CHECK_UNAVAILABLE');
  });

  it('an empty wallet still ends the walk at once, never passing the bill to a second vendor', async () => {
    const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE, GROQ], () =>
      Promise.resolve(
        jsonResponse(402, {
          errorCode: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
          availableMicroUsd: 0,
        }),
      ),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(paths(h)).toEqual(['reserve']);
    expect(failedPayload(h).reasonCode).toBe('INSUFFICIENT_CREDIT');
  });

  it('publishes the monthly plan limit under its own reason code, not as missing credit', async () => {
    const h = await buildHarness(buildFile(), [GEMINI_TRANSCRIBE, GROQ], () =>
      Promise.resolve(
        jsonResponse(402, {
          errorCode: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
          availableMicroUsd: 0,
        }),
      ),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(paths(h)).toEqual(['reserve']);
    expect(failedPayload(h).reasonCode).toBe('PROVIDER_COST_BUDGET_EXCEEDED');
  });

  it('Gemini: sends the GRANTED ceiling and finalizes on usageMetadata tokens', async () => {
    mockedGemini.mockResolvedValue({
      text: 'gemini words',
      usage: {
        promptTokens: 110,
        completionTokens: 40,
        cachedPromptTokens: 0,
        reasoningTokens: 12,
      },
    });
    // Asked for 3*8+1024 = 1,048; auth granted 700.
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, heldReply(700))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(h.wire()[0]?.body).toMatchObject({
      requestId: 'transcription:file-1:GEMINI',
      surface: PaygSurface.TRANSCRIPTION,
      promptTokens: RESERVED_SECONDS * 32 + 128,
      // The audio part of that prompt, held at the model's audio input rate.
      audioPromptTokens: RESERVED_SECONDS * 32,
      requestedMaxOutputTokens: 1_048,
    });
    expect(h.wire()[0]?.body).not.toHaveProperty('audioSeconds');
    expect(mockedGemini).toHaveBeenCalledWith(
      expect.any(String),
      'k',
      expect.any(String),
      'audio/webm',
      'gemini-2.5-flash',
      700,
      expect.stringContaining('Transcribe the attached audio verbatim'),
      undefined,
      undefined,
    );
    expect(h.wire()[1]).toEqual({
      path: 'finalize',
      body: expect.objectContaining({
        reservationId: 'res-1',
        usage: {
          promptTokens: 110,
          completionTokens: 40,
          cachedPromptTokens: 0,
          reasoningTokens: 12,
        },
      }),
    });
  });

  it('provider throw → exactly one release, no finalize, FAILED recorded', async () => {
    mockedGemini.mockRejectedValue(new Error('500 upstream'));
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1_048))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(paths(h)).toEqual(['reserve', 'release']);
    expect(h.wire()[1]?.body).toEqual({ reservationId: 'res-1', reason: 'PROVIDER_ERROR' });
    expect(failedPayload(h).reasonCode).toBe('PROVIDER_ERROR');
    expect(h.files.saveExtractionResult).toHaveBeenCalledWith(
      'file-1',
      expect.objectContaining({ extractedText: AUDIO_PLACEHOLDER }),
    );
  });

  it('a provider timeout releases with reason TIMEOUT', async () => {
    mockedGemini.mockRejectedValue(Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }));
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1_048))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(h.wire()[1]?.body).toEqual({ reservationId: 'res-1', reason: 'TIMEOUT' });
  });

  it('an empty transcript releases the hold instead of charging for silence', async () => {
    mockedGemini.mockResolvedValue({ text: '  ' });
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1_048))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    // No other model to ask: one call, its hold goes back, and silence is the result.
    expect(paths(h)).toEqual(['reserve', 'release']);
    expect(mockedGemini).toHaveBeenCalledTimes(1);
  });

  it('a credit refusal on the second opinion still ends the walk (rule 37 item 18)', async () => {
    mockedGemini.mockResolvedValue({ text: '' });
    mockedOpenAi.mockResolvedValue({ text: 'must never be called', durationSeconds: 1 });
    let n = 0;
    const h = await buildHarness(buildFile(), [GEMINI, OPENAI], () => {
      n += 1;
      return Promise.resolve(
        n === 1
          ? jsonResponse(200, heldReply(1_048))
          : jsonResponse(402, {
              errorCode: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
              availableMicroUsd: 0,
            }),
      );
    });

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGemini).toHaveBeenCalledTimes(1);
    expect(mockedOpenAi).not.toHaveBeenCalled();
    expect(paths(h)).toEqual(['reserve', 'release', 'reserve']);
    expect(failedPayload(h).reasonCode).toBe('INSUFFICIENT_CREDIT');
  });

  it('modality fall-through takes a SECOND hold under a distinct requestId, the first released', async () => {
    const rejection = Object.assign(new Error('Request failed with status code 400'), {
      response: {
        status: 400,
        data: { error: { message: 'Audio input modality is not enabled for models/x' } },
      },
    });
    mockedGemini.mockRejectedValue(rejection);
    mockedOpenAi.mockResolvedValue({ text: 'fallback words', durationSeconds: 2 });
    let n = 0;
    const h = await buildHarness(buildFile(), [GEMINI, OPENAI], () => {
      n += 1;
      return Promise.resolve(
        jsonResponse(200, { ...(heldReply(1_048) as object), reservationId: `res-${String(n)}` }),
      );
    });

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(paths(h)).toEqual(['reserve', 'release', 'reserve', 'finalize']);
    const [firstReserve, release, secondReserve, finalize] = h.wire();
    expect(firstReserve?.body.requestId).toBe('transcription:file-1:GEMINI');
    expect(secondReserve?.body.requestId).toBe('transcription:file-1:OPENAI');
    expect(release?.body.reservationId).toBe('res-1');
    expect(finalize?.body).toMatchObject({ reservationId: 'res-2', audioSeconds: 2 });
  });

  it('402 → no provider call, no fall-through, FAILED with INSUFFICIENT_CREDIT', async () => {
    const h = await buildHarness(buildFile(), [GEMINI, OPENAI], () =>
      Promise.resolve(
        jsonResponse(402, {
          errorCode: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
          availableMicroUsd: 0,
        }),
      ),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGemini).not.toHaveBeenCalled();
    expect(mockedOpenAi).not.toHaveBeenCalled();
    expect(paths(h)).toEqual(['reserve']);
    const failed = failedPayload(h);
    expect(failed.reasonCode).toBe('INSUFFICIENT_CREDIT');
    expect(failed.reason).toBe(TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE);
    expect(h.files.saveExtractionResult).toHaveBeenCalledWith('file-1', {
      extractedText: AUDIO_PLACEHOLDER,
      extractionError: TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
      status: FileIngestionStatus.COMPLETED,
    });
  });

  it('meter unreachable → fails closed with CREDIT_CHECK_UNAVAILABLE, no provider call', async () => {
    const h = await buildHarness(buildFile(), [GEMINI, OPENAI], () =>
      Promise.reject(new Error('ECONNREFUSED')),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGemini).not.toHaveBeenCalled();
    expect(mockedOpenAi).not.toHaveBeenCalled();
    const failed = failedPayload(h);
    expect(failed.reasonCode).toBe('CREDIT_CHECK_UNAVAILABLE');
    expect(failed.reason).toBe(TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE);
  });

  it('an unpriced model is a check that could not run, not an empty wallet', async () => {
    const h = await buildHarness(buildFile(), [OPENAI], () =>
      Promise.resolve(jsonResponse(402, { errorCode: BillingErrorCode.PAYG_MODEL_UNPRICED })),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedOpenAi).not.toHaveBeenCalled();
    expect(failedPayload(h).reasonCode).toBe('CREDIT_CHECK_UNAVAILABLE');
  });

  it('a clamped hold is released and refused — never a transcript cut off mid-clip', async () => {
    const h = await buildHarness(buildFile(), [GEMINI, OPENAI], () =>
      Promise.resolve(jsonResponse(200, heldReply(200, true))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGemini).not.toHaveBeenCalled();
    expect(mockedOpenAi).not.toHaveBeenCalled();
    expect(paths(h)).toEqual(['reserve', 'release']);
    expect(h.wire()[1]?.body).toEqual({ reservationId: 'res-1', reason: 'CANCELLED' });
    expect(failedPayload(h).reasonCode).toBe('INSUFFICIENT_CREDIT');
  });

  it('unmetered (exempt / admin / kill switch) → provider called, nothing to settle', async () => {
    mockedGemini.mockResolvedValue({ text: 'free words' });
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, { metered: false, reason: 'ADMIN_BYPASS' })),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(mockedGemini).toHaveBeenCalledTimes(1);
    expect(paths(h)).toEqual(['reserve']);
    expect(h.files.saveExtractionResult).toHaveBeenCalledWith(
      'file-1',
      expect.objectContaining({ extractedText: 'free words' }),
    );
  });

  it('a redelivered job whose file already has a transcript takes no hold', async () => {
    const h = await buildHarness(
      buildFile({ extractedText: 'An earlier transcript.' }),
      [GEMINI],
      () => Promise.resolve(jsonResponse(200, heldReply(1_048))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    expect(h.fetchMock).not.toHaveBeenCalled();
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it('never logs a balance (rule 37 item 4)', async () => {
    const lines: string[] = [];
    const capture = (message: unknown): void => {
      lines.push(String(message));
    };
    vi.spyOn(Logger.prototype, 'log').mockImplementation(capture);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(capture);
    mockedOpenAi.mockResolvedValue({ text: 'hello', durationSeconds: 1 });
    const h = await buildHarness(buildFile(), [OPENAI], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    await h.manager.handleJob({ fileId: 'file-1', userId: 'uploader-1' });

    const meterLines = lines.filter((line) => line.includes('surface=TRANSCRIPTION'));
    expect(meterLines.length).toBeGreaterThan(0);
    for (const line of meterLines) {
      expect(line).not.toMatch(/9700|9_700|available|heldMicro/i);
      expect(line).toContain('reservationId=res-1');
    }
  });
});

// Multimodal batch 7 — a VIDEO's audio track through the same meter. The row
// is never written here (VideoProcessingManager owns that write); what is
// asserted is the wire: its own request-id scope, charged to the uploader,
// held on the MEASURED seconds rather than a byte estimate.
describe('TranscriptionManager.transcribeDerivedAudio — video audio track', () => {
  const DERIVED = {
    fileId: 'video-1',
    userId: 'uploader-1',
    audioBase64: Buffer.from('mp3').toString('base64'),
    mimeType: 'audio/mpeg',
    sizeBytes: 96_000,
    audioSeconds: 42,
    requestScope: 'video-audio',
    instruction: 'TIMESTAMPED',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Groq: holds the measured seconds under a video-scoped request id and returns segments', async () => {
    mockedOpenAi.mockResolvedValue({
      text: 'hi there',
      durationSeconds: 41.2,
      segments: [{ startMs: 0, endMs: 2_000, text: 'hi there' }],
    });
    const h = await buildHarness(buildFile(), [GROQ], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    const outcome = await h.manager.transcribeDerivedAudio(DERIVED);

    expect(outcome).toEqual({
      status: DerivedTranscriptionStatus.TRANSCRIBED,
      text: 'hi there',
      segments: [{ startMs: 0, endMs: 2_000, text: 'hi there' }],
      provider: 'GROQ',
      model: 'whisper-large-v3-turbo',
    });
    const [reserve, finalize] = h.wire();
    expect(reserve?.body).toMatchObject({
      userId: 'uploader-1',
      requestId: 'transcription:video-1:video-audio:GROQ',
      oncePerRequestId: true,
      surface: PaygSurface.TRANSCRIPTION,
      audioSeconds: 42,
    });
    expect(finalize?.body).toMatchObject({ audioSeconds: 42 });
    expect(h.files.saveExtractionResult).not.toHaveBeenCalled();
    expect(h.rabbit.publish).not.toHaveBeenCalled();
  });

  it('Gemini: is sent the timestamped instruction', async () => {
    mockedGemini.mockResolvedValue({ text: '[00:01] hello' });
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, heldReply(700))),
    );

    const outcome = await h.manager.transcribeDerivedAudio(DERIVED);

    expect(outcome).toMatchObject({
      status: DerivedTranscriptionStatus.TRANSCRIBED,
      text: '[00:01] hello',
      segments: [],
    });
    expect(mockedGemini).toHaveBeenCalledWith(
      expect.any(String),
      'k',
      DERIVED.audioBase64,
      'audio/mpeg',
      'gemini-2.5-flash',
      700,
      expect.stringMatching(/^TIMESTAMPED Rules: /u),
      undefined,
      undefined,
    );
    expect(h.wire()[0]?.body).toMatchObject({
      requestId: 'transcription:video-1:video-audio:GEMINI',
    });
  });

  it('a 402 is a FAILED outcome with the readable reason — no provider call, no row write', async () => {
    const h = await buildHarness(buildFile(), [GROQ], () =>
      Promise.resolve(
        jsonResponse(402, {
          errorCode: BillingErrorCode.PAYG_CREDIT_EXHAUSTED,
          message: 'no credit',
        }),
      ),
    );

    const outcome = await h.manager.transcribeDerivedAudio(DERIVED);

    expect(outcome).toEqual({
      status: DerivedTranscriptionStatus.FAILED,
      reason: TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
    });
    expect(mockedOpenAi).not.toHaveBeenCalled();
    expect(h.files.saveExtractionResult).not.toHaveBeenCalled();
  });

  it('a provider error releases the hold and comes back FAILED', async () => {
    mockedOpenAi.mockRejectedValue(new Error('upstream 500'));
    const h = await buildHarness(buildFile(), [GROQ], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    const outcome = await h.manager.transcribeDerivedAudio(DERIVED);

    // The raw "upstream 500" stays in the log; the video document gets the readable reason.
    expect(outcome).toEqual({
      status: DerivedTranscriptionStatus.FAILED,
      reason: TRANSCRIPTION_PROVIDER_FAILED_MESSAGE,
    });
    expect(paths(h)).toEqual(['reserve', 'release']);
  });

  it('no capable connector → FAILED without touching the meter', async () => {
    const h = await buildHarness(buildFile(), [], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );
    const outcome = await h.manager.transcribeDerivedAudio(DERIVED);
    expect(outcome.status).toBe(DerivedTranscriptionStatus.FAILED);
    expect(h.wire()).toEqual([]);
  });

  it('a derived track over the byte ceiling is refused before any lookup', async () => {
    const h = await buildHarness(buildFile(), [GROQ], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );
    const outcome = await h.manager.transcribeDerivedAudio({
      ...DERIVED,
      sizeBytes: 13 * 1024 * 1024,
    });
    expect(outcome.status).toBe(DerivedTranscriptionStatus.FAILED);
    expect(h.capability.findCapableModels).not.toHaveBeenCalled();
  });
});

describe('TranscriptionManager.transcribeDerivedAudio — cancelled video (pack section 72)', () => {
  const derived = (signal: AbortSignal) => ({
    fileId: 'video-1',
    userId: 'uploader-1',
    audioBase64: Buffer.from('mp3').toString('base64'),
    mimeType: 'audio/mpeg',
    sizeBytes: 96_000,
    audioSeconds: 42,
    requestScope: 'video-audio',
    instruction: 'TIMESTAMPED',
    signal,
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('a cancel during the provider call: aborts it, RELEASES the hold as CANCELLED, never finalizes, never tries the next provider', async () => {
    const controller = new AbortController();
    mockedGemini.mockImplementation(async (...args: unknown[]) => {
      const signal = args[7] as AbortSignal;
      controller.abort();
      expect(signal.aborted).toBe(true);
      throw Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });
    });
    const h = await buildHarness(buildFile(), [GEMINI, GROQ], () =>
      Promise.resolve(jsonResponse(200, heldReply(700))),
    );

    const outcome = await h.manager.transcribeDerivedAudio(derived(controller.signal));

    expect(outcome).toEqual({ status: DerivedTranscriptionStatus.CANCELLED, holdReleased: true });
    expect(paths(h)).toEqual(['reserve', 'release']);
    expect(h.wire()[1]?.body).toEqual({ reservationId: 'res-1', reason: 'CANCELLED' });
    expect(mockedGemini).toHaveBeenCalledTimes(1);
    expect(mockedGemini.mock.calls[0]?.[7]).toBe(controller.signal);
    expect(mockedOpenAi).not.toHaveBeenCalled();
  });

  it('an answer that races the cancel was billed by the vendor: the hold is FINALIZED on what it measured, never released', async () => {
    const controller = new AbortController();
    mockedOpenAi.mockImplementation(async () => {
      controller.abort();
      return { text: 'hi there', durationSeconds: 41 };
    });
    const h = await buildHarness(buildFile(), [GROQ], () =>
      Promise.resolve(jsonResponse(200, heldReply(1))),
    );

    const outcome = await h.manager.transcribeDerivedAudio(derived(controller.signal));

    expect(outcome).toEqual({ status: DerivedTranscriptionStatus.CANCELLED, holdReleased: false });
    expect(paths(h)).toEqual(['reserve', 'finalize']);
    expect(h.wire()[1]?.body).toMatchObject({ reservationId: 'res-1' });
    expect(paths(h)).not.toContain('release');
  });

  it('cancelled before the call: no lookup, no hold, no provider', async () => {
    const controller = new AbortController();
    controller.abort();
    const h = await buildHarness(buildFile(), [GEMINI], () =>
      Promise.resolve(jsonResponse(200, heldReply(700))),
    );

    const outcome = await h.manager.transcribeDerivedAudio(derived(controller.signal));

    expect(outcome).toEqual({ status: DerivedTranscriptionStatus.CANCELLED, holdReleased: false });
    expect(h.wire()).toEqual([]);
    expect(h.capability.findCapableModels).not.toHaveBeenCalled();
    expect(mockedGemini).not.toHaveBeenCalled();
  });
});
