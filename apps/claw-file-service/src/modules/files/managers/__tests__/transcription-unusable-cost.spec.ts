// A provider bills every 200, also one whose answer we cannot use (cut off at MAX_TOKENS, blocked,
// reasoning only, empty, a text-only model's refusal). These prove each is priced exactly once: the
// platform-paid chunk path hands it to its caller, the user-metered path releases the user's hold and
// books it as platform cost. The real adapter, walk, meter and cost manager run; only the HTTP calls,
// the rate card and the ledger table are stubbed.

import { type ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { PaygMeter } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { ModelCostClass, type ModelCostRates, PaygSurface } from '@claw/shared-types';
import type * as SharedUtilities from '@claw/shared-utilities';
import { GlobalExceptionFilter } from '../../../../app/filters/global-exception.filter';
import {
  TranscribeChunkErrorCode,
  TranscribeReadErrorCode,
  TranscriptionUnusableReason,
} from '../../../../common/enums';
import { TranscribeChunkException } from '../../../../common/errors';
import { FileMediaMetricsService } from '../../../metrics/services/file-media-metrics.service';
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
): Promise<Harness> => {
  const fetchMock = vi.fn((url: string, _init: RequestInit) =>
    Promise.resolve(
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
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  const ledger = { create: vi.fn().mockResolvedValue(undefined) };
  const rates = { findRates: vi.fn().mockResolvedValue(rateCard) };
  const moduleRef = await Test.createTestingModule({
    providers: [
      TranscriptionManager,
      TranscriptionMeterManager,
      TranscriptionCostManager,
      TranscriptionChunkManager,
      TranscriptionReadManager,
      FileMediaMetricsService,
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

  it('prices reasoning-only replies, each retry its own entry', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(thoughtOnly());

    const error = await chunkRefusal(harness);

    expect(error.failedAttempts).toHaveLength(2);
    expect(error.failedAttempts[0]).toMatchObject({
      reason: TranscriptionUnusableReason.THOUGHT_ONLY,
      outputTokens: 100,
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
      switchToHttp: () => ({ getResponse: () => response }),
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

describe('user-metered paths: the user is never charged, the platform books the cost', () => {
  const context = {
    fileId: 'file-1',
    userId: 'uploader-1',
    base64: dto.contentBase64,
    mimeType: 'audio/webm',
    sizeBytes: 2048,
  };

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
        },
      ],
    ]);
  });

  it('books both empty answers and settles nothing', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    httpPost.mockResolvedValue(said(' '));

    await harness.walk.runCandidates(context, [FLASH_LITE]);

    expect(harness.wire().map((call) => call.path)).not.toContain('finalize');
    expect(harness.ledger.create.mock.calls.map((call) => call[0].reason)).toEqual([
      TranscriptionUnusableReason.EMPTY,
      TranscriptionUnusableReason.EMPTY,
    ]);
  });

  it('books an answer that raced a cancel, on a released hold', async () => {
    const harness = await buildHarness([FLASH_LITE]);
    const cancel = new AbortController();
    httpPost.mockImplementation(async () => {
      cancel.abort();
      return said('words nobody gets');
    });

    await harness.walk.runCandidates({ ...context, signal: cancel.signal }, [FLASH_LITE]);

    expect(harness.wire().map((call) => call.path)).toEqual(['reserve', 'release']);
    expect(harness.ledger.create.mock.calls).toMatchObject([
      [{ reason: TranscriptionUnusableReason.CANCELLED, costMicroUsd: BigInt(SAID_COST) }],
    ]);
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
