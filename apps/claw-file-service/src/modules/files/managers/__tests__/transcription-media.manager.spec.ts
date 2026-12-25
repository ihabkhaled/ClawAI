// ADR-251: speech to text of one recording a user linked in research, at the PLATFORM's cost.
//
// Runs the REAL TranscriptionManager walk; only the provider adapters, the ffprobe probe, the
// ffmpeg manager and the rate card are stubbed. The PAYG wire (`fetch`) is stubbed to FAIL the
// test if it is ever called: no user is ever charged for this route.

import { CachedSettingsReader } from '@claw/shared-settings';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaygMeter } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { ModelCostClass, type ModelCostRates } from '@claw/shared-types';
import { TranscriptionTrialGateManager } from '../transcription-trial-gate.manager';
import { TranscribeMediaOutcome, TranscribeMediaRefusal } from '../../../../common/enums';
import { FileMediaMetricsService } from '../../../metrics/services/file-media-metrics.service';
import { FileSecurityManager } from '../file-security.manager';
import { transcribeWithGemini } from '../../adapters/gemini-transcription.adapter';
import { TranscriptionCapabilityClient } from '../../clients/transcription-capability.client';
import { TranscriptionRateClient } from '../../clients/transcription-rate.client';
import { TRANSCRIBE_MEDIA_MAX_BYTES } from '../../constants/transcribe-media.constants';
import { type TranscribeMediaDto, transcribeMediaSchema } from '../../dto/transcribe-media.dto';
import { FilesRepository } from '../../repositories/files.repository';
import { TranscriptionPlatformCostRepository } from '../../repositories/transcription-platform-cost.repository';
import { probePeakVolumeDb } from '../../utilities/audio-level.utility';
import { probeAudioSeconds } from '../../utilities/audio-duration.utility';
import { TranscriptionCostManager } from '../transcription-cost.manager';
import { TranscriptionMediaManager } from '../transcription-media.manager';
import { TranscriptionMeterManager } from '../transcription-meter.manager';
import { TranscriptionManager } from '../transcription.manager';
import { VideoMediaManager } from '../video-media.manager';

vi.mock('../../adapters/gemini-transcription.adapter', () => ({
  transcribeWithGemini: vi.fn(),
}));
vi.mock('../../adapters/openai-transcription.adapter', () => ({
  transcribeWithOpenAi: vi.fn(),
}));
vi.mock('../../utilities/audio-duration.utility', () => ({
  probeAudioSeconds: vi.fn(),
}));

const mockedGemini = vi.mocked(transcribeWithGemini);
const mockedProbe = vi.mocked(probeAudioSeconds);

const GEMINI = { provider: 'GEMINI', model: 'gemini-2.5-flash' };
const GEMINI_PRO = { provider: 'GEMINI', model: 'gemini-pro' };

const rates = (overrides: Partial<ModelCostRates> = {}): ModelCostRates => ({
  provider: 'GEMINI',
  model: 'gemini-2.5-flash',
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 1_000_000,
  outputPerMillionMicroUsd: 2_500_000,
  cachedInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
  imagePerUnitMicroUsd: null,
  audioPerUnitMicroUsd: null,
  videoPerUnitMicroUsd: null,
  toolCallPerUnitMicroUsd: null,
  searchCallPerUnitMicroUsd: null,
  ttsPerCharacterMicroUsd: null,
  costClass: ModelCostClass.CHEAP,
  isAdminOverride: false,
  effectiveFrom: '2026-01-01T00:00:00Z',
  lastVerifiedAt: null,
  source: 'SEED',
  ...overrides,
});

const dto = (overrides: Partial<TranscribeMediaDto> = {}): TranscribeMediaDto => ({
  requestId: 'job-1',
  fileName: 'talk.mp3',
  mimeType: 'audio/mpeg',
  contentBase64: Buffer.from('ID3-fake-mp3').toString('base64'),
  maxSeconds: 600,
  maxCostMicroUsd: 150_000,
  ...overrides,
});

const staying = { hasLeft: () => false, onUndelivered: (): void => {} };

type Probe = { durationMs: number; hasVideo: boolean; hasAudio: boolean };

let settingRows: ReturnType<typeof storedRow>[] = [];
beforeEach(() => {
  settingRows = [];
});

async function harness(
  candidates: { provider: string; model: string }[] = [GEMINI],
  rateFor: (model: string) => ModelCostRates | null = () => rates(),
  probe: Probe | null = null,
) {
  const capability = {
    findCapableModels: vi.fn().mockResolvedValue(candidates),
    fetchConnectorConfig: vi.fn().mockResolvedValue({ apiKey: 'k', baseUrl: null }),
  };
  const media = {
    withBufferWorkspace: vi.fn(async (_bytes: Buffer, work: (w: object) => unknown) => work({})),
    probe: vi.fn(async () =>
      probe === null
        ? { ok: false, reason: 'CORRUPT_CONTAINER', detail: 'audio' }
        : { ok: true, summary: { ...probe, width: 640, height: 360, videoCodec: 'h264' } },
    ),
    extractAudio: vi.fn(async () => Buffer.from('derived-mp3')),
    measurePeakVolume: vi.fn(async () => -3),
  };
  const ledger = { create: vi.fn() };
  const fetchMock = vi.fn(() => Promise.reject(new Error('PAYG wire must not be called')));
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
      {
        provide: CachedSettingsReader,
        useValue: await createLoadedSettingsReader(async () => settingRows),
      },
      TranscriptionMediaManager,
      FileMediaMetricsService,
      // ADR-262: the scan itself is proved in every-byte-path-scanned.spec.ts; here the bytes are clean.
      {
        provide: FileSecurityManager,
        useValue: { assertClean: vi.fn().mockResolvedValue(undefined) },
      },
      { provide: VideoMediaManager, useValue: media },
      { provide: TranscriptionPlatformCostRepository, useValue: ledger },
      { provide: FilesRepository, useValue: {} },
      { provide: RabbitMQService, useValue: { publish: vi.fn(), subscribe: vi.fn() } },
      { provide: TranscriptionCapabilityClient, useValue: capability },
      {
        provide: TranscriptionRateClient,
        useValue: { findRates: vi.fn(async (_p: string, model: string) => rateFor(model)) },
      },
      {
        provide: PaygMeter,
        useValue: new PaygMeter({
          authServiceUrl: 'http://auth-service:4001',
          interServiceToken: 'test-inter-service-token-000000000000',
          exemptProviders: [],
        }),
      },
    ],
  }).compile();
  return {
    manager: moduleRef.get(TranscriptionMediaManager),
    media,
    capability,
    ledger,
    fetchMock,
  };
}

vi.mock('../../utilities/audio-level.utility', () => ({
  probePeakVolumeDb: vi.fn(() => Promise.resolve(-12)),
}));

const heard = (text: string) => ({
  text,
  usage: { promptTokens: 4_000, completionTokens: 100, cachedPromptTokens: 0, reasoningTokens: 0 },
});

describe('TranscriptionMediaManager (ADR-251 platform-paid linked recording)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedProbe.mockResolvedValue(120);
    mockedGemini.mockResolvedValue(heard('[00:00] Welcome.\n[01:15] The rate was 24.1 percent.'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('transcribes an audio file with timed segments, priced, with no wallet hold', async () => {
    const h = await harness();
    const result = await h.manager.transcribe(dto(), staying);

    expect(result.outcome).toBe(TranscribeMediaOutcome.TRANSCRIBED);
    expect(result.segments).toEqual([
      { startSec: 0, text: 'Welcome.' },
      { startSec: 75, text: 'The rate was 24.1 percent.' },
    ]);
    expect(result).toMatchObject({
      provider: 'GEMINI',
      durationSeconds: 120,
      // 4000 * 1 + 100 * 2.5 = 4250 micro-USD.
      costMicroUsd: 4_250,
      costKnown: true,
    });
    expect(h.fetchMock).not.toHaveBeenCalled();
    expect(h.ledger.create).not.toHaveBeenCalled();
    expect(mockedGemini.mock.calls[0]?.[6]).toContain('[mm:ss]');
  });

  it('keeps a number read aloud, and drops invented time marks', async () => {
    mockedGemini.mockResolvedValue(heard('[00:00] 0100 555 1234'));
    const h = await harness();
    await expect(h.manager.transcribe(dto(), staying)).resolves.toMatchObject({
      outcome: TranscribeMediaOutcome.TRANSCRIBED,
      segments: [{ startSec: 0, text: '0100 555 1234' }],
    });

    mockedGemini.mockResolvedValue(heard('00:02\n00:04'));
    await expect(h.manager.transcribe(dto(), staying)).resolves.toMatchObject({
      outcome: TranscribeMediaOutcome.NO_SPEECH,
      segments: [],
    });
  });

  it('refuses a recording longer than the caller allows before any provider is asked', async () => {
    const h = await harness();
    const result = await h.manager.transcribe(dto({ maxSeconds: 90 }), staying);

    expect(result).toMatchObject({
      outcome: TranscribeMediaOutcome.REFUSED,
      reason: TranscribeMediaRefusal.TOO_LONG,
      durationSeconds: 120,
      costMicroUsd: 0,
    });
    expect(h.capability.findCapableModels).not.toHaveBeenCalled();
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it('refuses audio whose length cannot be measured: an unmeasured clip cannot be capped', async () => {
    mockedProbe.mockResolvedValue(undefined);
    const h = await harness();
    const result = await h.manager.transcribe(dto(), staying);

    expect(result.reason).toBe(TranscribeMediaRefusal.UNREADABLE);
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it('asks no model whose worst case, retries included, could pass the money cap', async () => {
    const h = await harness([GEMINI_PRO], () =>
      rates({ inputPerMillionMicroUsd: 50_000_000, outputPerMillionMicroUsd: 200_000_000 }),
    );
    const result = await h.manager.transcribe(dto(), staying);

    expect(result).toMatchObject({
      outcome: TranscribeMediaOutcome.REFUSED,
      reason: TranscribeMediaRefusal.COST_CAP,
      costMicroUsd: 0,
    });
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it('skips an expensive or unpriced model for the next affordable one', async () => {
    const unpriced = { provider: 'GEMINI', model: 'unpriced' };
    const h = await harness([unpriced, GEMINI], (model) => (model === 'unpriced' ? null : rates()));
    const result = await h.manager.transcribe(dto(), staying);

    expect(result.outcome).toBe(TranscribeMediaOutcome.TRANSCRIBED);
    expect(mockedGemini.mock.calls.map((call) => call[4])).toEqual(['gemini-2.5-flash']);
  });

  it('reads only the audio track of a video', async () => {
    const h = await harness([GEMINI], () => rates(), {
      durationMs: 61_000,
      hasVideo: true,
      hasAudio: true,
    });
    const result = await h.manager.transcribe(
      dto({ fileName: 'talk.mp4', mimeType: 'video/mp4' }),
      staying,
    );

    expect(result.durationSeconds).toBe(61);
    expect(h.media.extractAudio).toHaveBeenCalled();
    expect(mockedGemini.mock.calls[0]?.[2]).toBe(Buffer.from('derived-mp3').toString('base64'));
    expect(mockedGemini.mock.calls[0]?.[3]).toBe('audio/mpeg');
  });

  it('spends nothing on a silent track', async () => {
    const h = await harness([GEMINI], () => rates(), {
      durationMs: 10_000,
      hasVideo: true,
      hasAudio: true,
    });
    h.media.measurePeakVolume.mockResolvedValue(-91);
    const result = await h.manager.transcribe(
      dto({ fileName: 'a.mp4', mimeType: 'video/mp4' }),
      staying,
    );

    expect(result).toMatchObject({ outcome: TranscribeMediaOutcome.NO_SPEECH, costMicroUsd: 0 });
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it.each([
    [-52, false],
    [-50, true],
    [-48, true],
    [null, true],
  ])('a peak of %s dB at the default level is sent: %s', async (peakDb, isSent) => {
    vi.mocked(probePeakVolumeDb).mockResolvedValueOnce(peakDb);
    const h = await harness();

    await h.manager.transcribe(dto(), staying).catch(() => undefined);

    expect(mockedGemini.mock.calls.length > 0).toBe(isSent);
  });

  it('sends a -52 dB recording once an admin lowers the silence level', async () => {
    settingRows = [storedRow('file.stt.silencePeakDb', '-60')];
    vi.mocked(probePeakVolumeDb).mockResolvedValueOnce(-52);
    const h = await harness();

    await h.manager.transcribe(dto(), staying).catch(() => undefined);

    expect(mockedGemini).toHaveBeenCalled();
  });

  it('spends nothing on a silent audio file', async () => {
    vi.mocked(probePeakVolumeDb).mockResolvedValueOnce(-91);
    const h = await harness();

    const result = await h.manager.transcribe(dto(), staying);

    expect(result).toMatchObject({ outcome: 'NO_SPEECH', costMicroUsd: 0 });
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it('accepts a generic content type and lets the extension decide', async () => {
    const h = await harness();
    const result = await h.manager.transcribe(
      dto({ mimeType: 'application/ogg', fileName: 'a.ogg' }),
      staying,
    );
    expect(result.outcome).toBe(TranscribeMediaOutcome.TRANSCRIBED);
  });

  it('refuses an unsupported file and an oversized one', async () => {
    const h = await harness();
    expect((await h.manager.transcribe(dto({ fileName: 'a.exe' }), staying)).reason).toBe(
      TranscribeMediaRefusal.UNSUPPORTED,
    );
    const big = Buffer.alloc(TRANSCRIBE_MEDIA_MAX_BYTES + 1).toString('base64');
    expect((await h.manager.transcribe(dto({ contentBase64: big }), staying)).reason).toBe(
      TranscribeMediaRefusal.TOO_LARGE,
    );
    expect(mockedGemini).not.toHaveBeenCalled();
  });

  it('reports what a blocked, billed call cost', async () => {
    const { TranscriptionResponseError } = await import('../../../../common/errors');
    const { TranscriptionResponseIssue } = await import('../../../../common/enums');
    mockedGemini.mockRejectedValue(
      new TranscriptionResponseError(TranscriptionResponseIssue.BLOCKED, 'blocked', heard('')),
    );
    const h = await harness();
    const result = await h.manager.transcribe(dto(), staying);

    expect(result.outcome).toBe(TranscribeMediaOutcome.FAILED);
    expect(result.costMicroUsd).toBe(4_250);
  });

  it('books the cost itself when research-service has hung up', async () => {
    const h = await harness();
    await h.manager.transcribe(dto(), {
      hasLeft: () => false,
      onUndelivered: (listener) => listener(),
    });

    await vi.waitFor(() =>
      expect(h.ledger.create).toHaveBeenCalledWith(
        expect.objectContaining({ surface: 'RESEARCH_MEDIA' }),
      ),
    );
  });

  it('bounds the wire: no caller may ask past the hard ceilings', () => {
    expect(transcribeMediaSchema.safeParse(dto()).success).toBe(true);
    expect(transcribeMediaSchema.safeParse(dto({ maxSeconds: 901 })).success).toBe(false);
    expect(transcribeMediaSchema.safeParse(dto({ maxCostMicroUsd: 500_001 })).success).toBe(false);
    expect(transcribeMediaSchema.safeParse({ ...dto(), userId: 'x' }).success).toBe(false);
  });
});
