// A provider bills every 200, also one whose answer we cannot use (cut off at MAX_TOKENS, blocked,
// reasoning only, empty, a text-only model's refusal). These prove each is priced exactly once: the
// platform-paid chunk path hands it to its caller, the user-metered path releases the user's hold and
// books it as platform cost. The real adapter, walk, meter and cost manager run; only the HTTP calls,
// the rate card and the ledger table are stubbed.

import { CachedSettingsReader } from '@claw/shared-settings';
import { TranscriptionTrialGateManager } from '../transcription-trial-gate.manager';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { type ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { PaygMeter } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  ModelCostClass,
  type ModelCostRates,
  PaygSurface,
  TranscribeChunkPayer,
} from '@claw/shared-types';
import type * as SharedUtilities from '@claw/shared-utilities';
import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import {
  TranscribeChunkErrorCode,
  TranscribeReadErrorCode,
  TranscriptionUnusableReason,
} from '../../../../common/enums';
import { TranscribeChunkException } from '../../../../common/errors';
import { FileMediaMetricsService } from '../../../metrics/services/file-media-metrics.service';
import { FileSecurityManager } from '../file-security.manager';
import { TranscriptionCapabilityClient } from '../../clients/transcription-capability.client';
import { TranscriptionRateClient } from '../../clients/transcription-rate.client';
import { type TranscribeChunkDto } from '../../dto/transcribe-chunk.dto';
import { FilesRepository } from '../../repositories/files.repository';
import { TranscriptionPlatformCostRepository } from '../../repositories/transcription-platform-cost.repository';
import { probeAudioSeconds } from '../../utilities/audio-duration.utility';
import { TranscriptionChunkManager } from '../transcription-chunk.manager';
import { TranscriptionCostManager } from '../transcription-cost.manager';
import { TranscriptionManager } from '../transcription.manager';
import { TranscriptionMeterManager } from '../transcription-meter.manager';
import { TranscriptionReadManager } from '../transcription-read.manager';
import { VideoMediaManager } from '../video-media.manager';
import { VideoPlanLimitManager } from '../video-plan-limit.manager';

const httpPost = vi.fn();

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedUtilities>()),
  httpPost: (...args: unknown[]) => httpPost(...args),
}));
vi.mock('../../utilities/audio-duration.utility', () => ({ probeAudioSeconds: vi.fn() }));

const mockedProbe = vi.mocked(probeAudioSeconds);

const FLASH_LITE = { provider: 'GEMINI', model: 'gemini-2.5-flash-lite' };
const FLASH = { provider: 'GEMINI', model: 'gemini-3.5-flash-lite' };

/** Google's own reply to a cut-off call, captured 2026-12-01 (gemini-2.5-flash-lite, 8 s). */
const cutOff = () => ({
  candidates: [
    {
      content: { parts: [{ text: 'The audio contains a series of' }] },
      finishReason: 'MAX_TOKENS',
    },
  ],
  usageMetadata: {
    promptTokenCount: 278,
    candidatesTokenCount: 5,
    totalTokenCount: 283,
    promptTokensDetails: [
      { modality: 'TEXT', tokenCount: 22 },
      { modality: 'AUDIO', tokenCount: 256 },
    ],
  },
});
const blocked = () => ({
  candidates: [{ finishReason: 'RECITATION' }],
  usageMetadata: { promptTokenCount: 278, totalTokenCount: 278 },
});
const thoughtOnly = () => ({
  candidates: [{ content: { parts: [{ text: 'hmm', thought: true }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 278, thoughtsTokenCount: 100, totalTokenCount: 378 },
});
const said = (text: string) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 10, totalTokenCount: 310 },
});
const httpFailure = (status: number, message = 'x'): Error =>
  Object.assign(new Error(`Request failed with status code ${String(status)}`), {
    response: { status, data: { error: { message } } },
  });

/** Per million: 1 USD in, 2 USD out, so the micro-USD figures can be read off the tokens. */
const RATES = {
  provider: 'GEMINI',
  model: 'm',
  version: 1,
  currency: 'USD',
  inputPerMillionMicroUsd: 1_000_000,
  outputPerMillionMicroUsd: 2_000_000,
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
} as ModelCostRates;
const CUT_OFF_COST = 278 + 5 * 2;
const BLOCKED_COST = 278;
const SAID_COST = 300 + 10 * 2;

interface Harness {
  chunk: TranscriptionChunkManager;
  walk: TranscriptionManager;
  reader: TranscriptionReadManager;
  ledger: { create: Mock };
  rates: { findRates: Mock };
  wire: () => { path: string; body: Record<string, unknown> }[];
}

const buildHarness = async (
  candidates: { provider: string; model: string }[],
  rateCard: ModelCostRates | null = RATES,
  onReserve: () => void = () => {},
): Promise<Harness> => {
  const fetchMock = vi.fn((url: string, _init: RequestInit) => {
    if (url.endsWith('/reserve')) onReserve();
    return Promise.resolve(
      Response.json(
        url.endsWith('/reserve')
          ? {
              metered: true,
              reservationId: 'res-1',
              maxOutputTokens: 900,
              clamped: false,
              heldMicroUsd: 300,
              availableAfterMicroUsd: 9_700,
            }
          : {},
      ),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  const ledger = { create: vi.fn().mockResolvedValue(undefined) };
  const rates = { findRates: vi.fn().mockResolvedValue(rateCard) };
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
      TranscriptionChunkManager,
      TranscriptionReadManager,
      FileMediaMetricsService,
      // ADR-262: the scan itself is proved in every-byte-path-scanned.spec.ts; here the bytes are clean.
      {
        provide: FileSecurityManager,
        useValue: { assertClean: vi.fn().mockResolvedValue(undefined) },
      },
      { provide: TranscriptionPlatformCostRepository, useValue: ledger },
      { provide: TranscriptionRateClient, useValue: rates },
      { provide: FilesRepository, useValue: {} },
      { provide: RabbitMQService, useValue: { publish: vi.fn(), subscribe: vi.fn() } },
      {
        provide: TranscriptionCapabilityClient,
        useValue: {
          findCapableModels: vi.fn().mockResolvedValue(candidates),
          fetchConnectorConfig: vi.fn().mockResolvedValue({ apiKey: 'k', baseUrl: null }),
        },
      },
      {
        provide: VideoMediaManager,
        useValue: {
          withBufferWorkspace: vi.fn().mockRejectedValue(new Error('no container to probe')),
        },
      },
      { provide: VideoPlanLimitManager, useValue: {} },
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
    chunk: moduleRef.get(TranscriptionChunkManager),
    walk: moduleRef.get(TranscriptionManager),
    reader: moduleRef.get(TranscriptionReadManager),
    ledger,
    rates,
    wire: () =>
      fetchMock.mock.calls.map(([url, init]) => ({
        path: url.slice(url.lastIndexOf('/') + 1),
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
      })),
  };
};

const dto: TranscribeChunkDto = {
  contentBase64: Buffer.from('RIFF-fake-wav-bytes').toString('base64'),
  mimeType: 'audio/wav',
  requestId: 'hl:job-1:10010',
};

const chunkRefusal = async (harness: Harness): Promise<TranscribeChunkException> => {
  const caught: unknown = await harness.chunk.transcribe(dto).then(
    () => null,
    (error: unknown) => error,
  );
  expect(caught).toBeInstanceOf(TranscribeChunkException);
  return caught as TranscribeChunkException;
};

beforeEach(() => {
  httpPost.mockReset();
  mockedProbe.mockResolvedValue(8);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('platform-paid chunk: every billed attempt reaches the caller once', () => {
  it('a cut-off reply is priced apart from the transcript that followed it', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockResolvedValueOnce(cutOff()).mockResolvedValueOnce(said('hello there'));

    const result = await harness.chunk.transcribe(dto);

    // The successful call keeps the old fields: an older caller books what it booked before.
    expect(result).toMatchObject({ text: 'hello there', costMicroUsd: SAID_COST, costKnown: true });
    expect(result.failedAttempts).toEqual([
      {
        provider: 'GEMINI',
        model: 'gemini-2.5-flash-lite',
        reason: TranscriptionUnusableReason.TRUNCATED,
        durationSeconds: 8,
        inputTokens: 278,
        outputTokens: 5,
        costMicroUsd: CUT_OFF_COST,
        costKnown: true,
        estimated: false,
      },
    ]);
    // The caller books it; a second record here would count it twice.
    expect(harness.ledger.create).not.toHaveBeenCalled();
  });

  it('a walk that fails still reports what it cost, and stays a temporary 502', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockResolvedValue(cutOff());

    const error = await chunkRefusal(harness);

    expect(error.getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect(error.code).toBe(TranscribeChunkErrorCode.FAILED);
    expect(error.failedAttempts.map((attempt) => attempt.model)).toEqual([
      'gemini-2.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]);
    expect(error.failedAttempts.map((attempt) => attempt.costMicroUsd)).toEqual([
      CUT_OFF_COST,
      CUT_OFF_COST,
    ]);
  });

  it('a content-policy block is permanent: 422 with its own code and its cost', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockResolvedValue(blocked());

    const error = await chunkRefusal(harness);

    expect(error.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(error.code).toBe(TranscribeChunkErrorCode.BLOCKED);
    expect(error.code).toBe('TRANSCRIBE_CHUNK_BLOCKED');
    expect(error.failedAttempts).toMatchObject([
      { reason: TranscriptionUnusableReason.BLOCKED, costMicroUsd: BLOCKED_COST },
    ]);
    expect(httpPost).toHaveBeenCalledTimes(1);
  });

  it('a block after a cut-off is still permanent, with both calls priced', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockResolvedValueOnce(cutOff()).mockResolvedValueOnce(blocked());

    const error = await chunkRefusal(harness);

    expect(error.code).toBe(TranscribeChunkErrorCode.BLOCKED);
    expect(error.failedAttempts.map((attempt) => attempt.reason)).toEqual([
      TranscriptionUnusableReason.TRUNCATED,
      TranscriptionUnusableReason.BLOCKED,
    ]);
  });

  it('a block reached only because a rate limit moved the walk on stays temporary', async () => {
    const harness = await buildHarness([FLASH_LITE, { provider: 'OPENAI', model: 'x' }]);
    // Gemini is busy twice (the one backoff), then the next provider's model blocks.
    httpPost
      .mockRejectedValueOnce(httpFailure(429))
      .mockRejectedValueOnce(httpFailure(429))
      .mockResolvedValueOnce({ text: 'I cannot transcribe audio.' });

    const error = await chunkRefusal(harness);

    expect(error.getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect(error.code).toBe(TranscribeChunkErrorCode.FAILED);
  });

  it('prices a reasoning-only reply once, as a chunk with no speech and no retry', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(thoughtOnly());

    const result = await harness.chunk.transcribe(dto);

    expect(httpPost).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      noSpeech: true,
      failedAttempts: [],
      costMicroUsd: 278 + 100 * 2,
    });
  });

  it('prices a text-only model refusal that the walk moved past', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost
      .mockResolvedValueOnce(said('As an AI language model, I cannot transcribe audio.'))
      .mockResolvedValueOnce(said('real words'));

    const result = await harness.chunk.transcribe(dto);

    expect(result.failedAttempts).toMatchObject([
      { reason: TranscriptionUnusableReason.REFUSAL, costMicroUsd: SAID_COST },
    ]);
  });

  it('a call the provider refused with an HTTP error was not billed and is not reported', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockRejectedValueOnce(httpFailure(404)).mockResolvedValueOnce(said('words'));

    const result = await harness.chunk.transcribe(dto);

    expect(result.failedAttempts).toEqual([]);
  });

  it('an unreadable rate card is unknown, never a measured zero', async () => {
    const harness = await buildHarness([FLASH_LITE], null);
    httpPost.mockResolvedValue(cutOff());

    const error = await chunkRefusal(harness);

    expect(error.failedAttempts).toMatchObject([{ costMicroUsd: 0, costKnown: false }]);
  });

  it('puts the failed attempts in the error body a caller reads', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(blocked());
    const error = await chunkRefusal(harness);
    const json = vi.fn();
    const response = { status: vi.fn(() => ({ json })) };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ originalUrl: '/api/v1/internal/files/transcribe' }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    new GlobalExceptionFilter().catch(error, host);

    expect(response.status).toHaveBeenCalledWith(422);
    expect(json.mock.calls[0]?.[0]).toMatchObject({
      statusCode: 422,
      code: 'TRANSCRIBE_CHUNK_BLOCKED',
      failedAttempts: [{ costMicroUsd: BLOCKED_COST }],
    });
  });
});

const meteredContext = {
  fileId: 'file-1',
  userId: 'uploader-1',
  base64: dto.contentBase64,
  mimeType: 'audio/webm',
  sizeBytes: 2048,
};

describe('user-metered paths: the user is never charged, the platform books the cost', () => {
  const context = meteredContext;

  it('releases the cut-off attempt, charges only the transcript, books the cut-off once', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockResolvedValueOnce(cutOff()).mockResolvedValueOnce(said('hello there'));

    await harness.walk.runCandidates(context, [FLASH_LITE, FLASH]);

    expect(harness.wire().map((call) => call.path)).toEqual([
      'reserve',
      'release',
      'reserve',
      'finalize',
    ]);
    expect(harness.ledger.create.mock.calls).toEqual([
      [
        {
          surface: PaygSurface.TRANSCRIPTION,
          provider: 'GEMINI',
          model: 'gemini-2.5-flash-lite',
          reason: TranscriptionUnusableReason.TRUNCATED,
          // 2,048 bytes at the 1,000 B/s floor.
          durationSeconds: 3,
          inputTokens: 278,
          outputTokens: 5,
          costMicroUsd: BigInt(CUT_OFF_COST),
          estimated: false,
        },
      ],
    ]);
  });

  it('books both empty answers and settles nothing', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockResolvedValue(said(' '));

    await harness.walk.runCandidates(context, [FLASH_LITE, FLASH]);

    expect(harness.wire().map((call) => call.path)).not.toContain('finalize');
    expect(harness.ledger.create.mock.calls.map((call) => call[0].reason)).toEqual([
      TranscriptionUnusableReason.EMPTY,
      TranscriptionUnusableReason.EMPTY,
    ]);
  });

  it('finalizes a USABLE answer that raced a cancel: the vendor billed it, so the user is charged and the platform books nothing', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    const cancel = new AbortController();
    httpPost.mockImplementation(async () => {
      cancel.abort();
      return said('words nobody gets');
    });

    await harness.walk.runCandidates({ ...context, signal: cancel.signal }, [FLASH_LITE]);

    expect(harness.wire().map((call) => call.path)).toEqual(['reserve', 'finalize']);
    expect(harness.ledger.create).not.toHaveBeenCalled();
  });

  it('releases an UNUSABLE answer (empty) that raced a cancel: the user pays nothing, the platform books the cost', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    const cancel = new AbortController();
    httpPost.mockImplementation(async () => {
      cancel.abort();
      return said('   ');
    });

    await harness.walk.runCandidates({ ...context, signal: cancel.signal }, [FLASH_LITE]);

    expect(harness.wire().map((call) => call.path)).toEqual(['reserve', 'release']);
    expect(harness.wire().map((call) => call.path)).not.toContain('finalize');
    expect(harness.ledger.create).toHaveBeenCalledTimes(1);
  });

  it('books nothing for a provider HTTP error', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockRejectedValue(httpFailure(500));

    await harness.walk.runCandidates(context, [FLASH_LITE]);

    expect(harness.ledger.create).not.toHaveBeenCalled();
  });

  it('books an unknown cost as null, and a ledger that is down changes nothing', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH], null);
    harness.ledger.create.mockRejectedValue(new Error('database down'));
    httpPost.mockResolvedValueOnce(cutOff()).mockResolvedValueOnce(said('still works'));

    const outcome = await harness.walk.runCandidates(context, [FLASH_LITE, FLASH]);

    expect(outcome).toMatchObject({ status: 'COMPLETED', transcript: 'still works' });
    expect(harness.ledger.create.mock.calls[0]?.[0]).toMatchObject({ costMicroUsd: null });
  });

  it('a blocked read is a permanent 422 that charges nothing', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(blocked());

    await expect(
      harness.reader.read('user-1', {
        fileName: 'memo.mp3',
        contentBase64: Buffer.from('mp3').toString('base64'),
      }),
    ).rejects.toMatchObject({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      code: TranscribeReadErrorCode.BLOCKED,
    });
    expect(harness.wire().map((call) => call.path)).toEqual(['reserve', 'release']);
    expect(harness.ledger.create.mock.calls).toMatchObject([
      [{ surface: PaygSurface.TRANSCRIPTION_READ, reason: TranscriptionUnusableReason.BLOCKED }],
    ]);
  });
});

// A call that never answers carries no usage, but the provider may have billed it (2026-12-01
// follow-up). It is accounted once, as a bounded estimate flagged as one, and never charged to a
// user. The caller's patience is the walk's deadline, and a caller that left cannot book anything,
// so the platform ledger takes every call of that request.

const timedOut = (): Error =>
  Object.assign(new Error('timeout of 17000ms exceeded'), { code: 'ECONNABORTED' });
const networkFailure = (code: string, syscall?: string): Error =>
  Object.assign(new Error(code), {
    code,
    ...(syscall === undefined ? {} : { cause: { syscall } }),
  });
const aborted = (): Error => Object.assign(new Error('canceled'), { code: 'ERR_CANCELED' });

/** 8 s: 256 audio + 128 instruction tokens in, and the whole 1,088-token ceiling out. */
const BOUND_COST_8S = 384 + 1088 * 2;

const staying = { hasLeft: () => false, onUndelivered: () => {} };
const requestTimeoutOf = (call: number): number =>
  (httpPost.mock.calls[call]?.[2] as { timeout: number }).timeout;

describe('a speech call that never answers is accounted once, as a bounded estimate', () => {
  it('a timed-out chunk call reaches the caller as a flagged estimate, not as usage', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    httpPost.mockRejectedValue(timedOut());

    const error = await chunkRefusal(harness);

    expect(error.getStatus()).toBe(HttpStatus.BAD_GATEWAY);
    expect(error.failedAttempts).toEqual([
      {
        provider: 'GEMINI',
        model: 'gemini-2.5-flash-lite',
        reason: TranscriptionUnusableReason.TIMEOUT,
        durationSeconds: 8,
        // The provider reported no tokens: only the cost bound is an estimate.
        inputTokens: null,
        outputTokens: null,
        costMicroUsd: BOUND_COST_8S,
        costKnown: true,
        estimated: true,
      },
    ]);
    expect(harness.ledger.create).not.toHaveBeenCalled();
    expect(httpPost).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a connection reset after the request was sent', networkFailure('ECONNRESET'), 1],
    ['a response stream that broke', networkFailure('ERR_BAD_RESPONSE'), 1],
    ['a refused connection', networkFailure('ECONNREFUSED'), 0],
    ['a name that does not resolve', networkFailure('ENOTFOUND'), 0],
    ['a connect that timed out', networkFailure('ETIMEDOUT', 'connect'), 0],
    ['a provider error status', httpFailure(503), 0],
  ])('%s books %s estimate(s)', async (_name, failure, count) => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockRejectedValue(failure);

    const error = await chunkRefusal(harness);

    expect(error.failedAttempts).toHaveLength(count);
    expect(error.failedAttempts.every((attempt) => attempt.estimated)).toBe(true);
  });

  it('never estimates more than the longest chunk the route accepts', async () => {
    mockedProbe.mockResolvedValue(undefined);
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockRejectedValue(timedOut());
    const large = { ...dto, contentBase64: Buffer.alloc(1_500_000, 1).toString('base64') };

    await expect(harness.chunk.transcribe(large)).rejects.toMatchObject({
      failedAttempts: [{ durationSeconds: 30, costMicroUsd: 30 * 32 + 128 + (30 * 8 + 1024) * 2 }],
    });
  });

  it('a user-metered timeout releases the hold and books the bound under the granted ceiling', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockRejectedValue(timedOut());

    await harness.walk.runCandidates(meteredContext, [FLASH_LITE]);

    expect(harness.wire().map((call) => call.path)).toEqual(['reserve', 'release']);
    expect(harness.ledger.create.mock.calls).toEqual([
      [
        {
          surface: PaygSurface.TRANSCRIPTION,
          provider: 'GEMINI',
          model: 'gemini-2.5-flash-lite',
          reason: TranscriptionUnusableReason.TIMEOUT,
          durationSeconds: 3,
          inputTokens: null,
          outputTokens: null,
          // 3 s in, and the 900 tokens the hold granted out.
          costMicroUsd: BigInt(224 + 900 * 2),
          estimated: true,
        },
      ],
    ]);
  });

  it('estimates a per-second model from the seconds of audio it was sent', async () => {
    const harness = await buildHarness([{ provider: 'OPENAI', model: 'x' }], {
      ...RATES,
      provider: 'OPENAI',
      audioPerUnitMicroUsd: 100,
    });
    httpPost.mockRejectedValue(timedOut());

    await harness.walk.runCandidates({ ...meteredContext, audioSeconds: 12 }, [
      { provider: 'OPENAI', model: 'x' } as never,
    ]);

    expect(harness.ledger.create.mock.calls).toMatchObject([
      [{ durationSeconds: 12, costMicroUsd: 1200n, estimated: true }],
    ]);
  });

  it('a cancel that aborts a call in flight books an estimate', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    const cancel = new AbortController();
    httpPost.mockImplementation(async () => {
      cancel.abort();
      throw aborted();
    });

    await harness.walk.runCandidates({ ...meteredContext, signal: cancel.signal }, [FLASH_LITE]);

    expect(harness.wire().map((call) => call.path)).toEqual(['reserve', 'release']);
    expect(harness.ledger.create.mock.calls).toMatchObject([
      [{ reason: TranscriptionUnusableReason.CANCELLED, estimated: true }],
    ]);
  });

  it('a cancel that lands before the call is sent sends nothing and books nothing', async () => {
    const cancel = new AbortController();
    const harness = await buildHarness([FLASH_LITE], RATES, () => cancel.abort());

    await harness.walk.runCandidates({ ...meteredContext, signal: cancel.signal }, [FLASH_LITE]);

    expect(httpPost).not.toHaveBeenCalled();
    expect(harness.ledger.create).not.toHaveBeenCalled();
  });
});

describe('the caller deadline bounds every provider call of a chunk', () => {
  it('gives the provider what is left of the caller patience, less the reply margin', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(said('words'));

    await harness.chunk.transcribe(dto, { ...staying, timeoutMs: 20_000 });

    expect(requestTimeoutOf(0)).toBeLessThanOrEqual(17_000);
    expect(requestTimeoutOf(0)).toBeGreaterThan(15_000);
  });

  it.each([
    [undefined, 17_000],
    [TranscribeChunkPayer.HIGHLIGHT_STUDIO, 57_000],
  ])('without a stated patience, payer %s gets its own', async (payer, bound) => {
    const harness = await buildHarness([
      payer === undefined ? FLASH_LITE : { provider: 'GROQ', model: 'whisper-large-v3-turbo' },
    ]);
    httpPost.mockResolvedValue(payer === undefined ? said('words') : { text: 'words' });

    await harness.chunk.transcribe(payer === undefined ? dto : { ...dto, payer });

    expect(requestTimeoutOf(0)).toBeLessThanOrEqual(bound);
    expect(requestTimeoutOf(0)).toBeGreaterThan(bound - 2_000);
  });

  it('starts no paid call that could not answer in time', async () => {
    const harness = await buildHarness([FLASH_LITE]);

    await expect(
      harness.chunk.transcribe(dto, { ...staying, timeoutMs: 5_000 }),
    ).rejects.toMatchObject({ code: TranscribeChunkErrorCode.FAILED, failedAttempts: [] });
    expect(httpPost).not.toHaveBeenCalled();
  });

  it('does not wait out a rate limit when no time is left for the retry', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockRejectedValue(httpFailure(429));

    await expect(
      harness.chunk.transcribe(dto, { ...staying, timeoutMs: 7_000 }),
    ).rejects.toMatchObject({ code: TranscribeChunkErrorCode.FAILED });
    expect(httpPost).toHaveBeenCalledTimes(1);
  });

  it('leaves a user-metered call on the long provider timeout', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(said('words'));

    await harness.walk.runCandidates(meteredContext, [FLASH_LITE]);

    expect(requestTimeoutOf(0)).toBe(120_000);
  });
});

describe('a chunk whose caller left is booked by the platform, once', () => {
  /** A caller that can hang up: before the reply is ready, or while it is being sent. */
  const leaving = () => {
    let left = false;
    let waiting: (() => void) | null = null;
    return {
      hasLeft: () => left,
      onUndelivered: (listener: () => void) => {
        if (left) listener();
        else waiting = listener;
      },
      leave: () => {
        left = true;
        waiting?.();
        waiting = null;
      },
    };
  };
  const booked = (harness: Harness, rows: number) =>
    vi.waitFor(() => expect(harness.ledger.create).toHaveBeenCalledTimes(rows));

  it.each([[undefined, PaygSurface.LIVE_INTELLIGENCE]])(
    'books the real usage of an answer nobody received (%s)',
    async (payer, surface) => {
      const harness = await buildHarness([FLASH_LITE, FLASH]);
      const caller = leaving();
      httpPost.mockResolvedValueOnce(cutOff()).mockImplementationOnce(async () => {
        caller.leave();
        return said('words nobody receives');
      });

      await harness.chunk.transcribe(payer === undefined ? dto : { ...dto, payer }, caller);

      await booked(harness, 2);
      expect(harness.ledger.create.mock.calls.map((call) => call[0])).toMatchObject([
        { surface, reason: TranscriptionUnusableReason.TRUNCATED, estimated: false },
        {
          surface,
          reason: TranscriptionUnusableReason.UNDELIVERED,
          inputTokens: 300,
          outputTokens: 10,
          costMicroUsd: BigInt(SAID_COST),
          estimated: false,
        },
      ]);
    },
  );

  it('starts no further paid call once the caller has left', async () => {
    const harness = await buildHarness([FLASH_LITE, FLASH]);
    const caller = leaving();
    httpPost.mockImplementation(async () => {
      caller.leave();
      return cutOff();
    });

    await expect(harness.chunk.transcribe(dto, caller)).rejects.toBeInstanceOf(
      TranscribeChunkException,
    );

    expect(httpPost).toHaveBeenCalledTimes(1);
    await booked(harness, 1);
  });

  it('books a flagged estimate when the call of a caller who left never answered', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    const caller = leaving();
    httpPost.mockImplementation(async () => {
      caller.leave();
      throw timedOut();
    });

    await expect(harness.chunk.transcribe(dto, caller)).rejects.toBeInstanceOf(
      TranscribeChunkException,
    );

    await booked(harness, 1);
    expect(harness.ledger.create.mock.calls).toMatchObject([
      [
        {
          surface: PaygSurface.LIVE_INTELLIGENCE,
          reason: TranscriptionUnusableReason.TIMEOUT,
          estimated: true,
          costMicroUsd: BigInt(BOUND_COST_8S),
        },
      ],
    ]);
  });

  it('also books a caller that leaves while the reply is on its way', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    const caller = leaving();
    httpPost.mockResolvedValue(said('words lost on the way'));

    await harness.chunk.transcribe(dto, caller);
    expect(harness.ledger.create).not.toHaveBeenCalled();
    caller.leave();

    await booked(harness, 1);
    expect(harness.ledger.create.mock.calls[0]?.[0]).toMatchObject({
      reason: TranscriptionUnusableReason.UNDELIVERED,
      costMicroUsd: BigInt(SAID_COST),
    });
  });
});
