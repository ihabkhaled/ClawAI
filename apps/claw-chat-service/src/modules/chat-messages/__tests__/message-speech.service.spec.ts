import { HttpStatus, Logger } from '@nestjs/common';
import { afterEach, beforeEach, type Mock, type MockInstance, vi } from 'vitest';
import type { PaygHold } from '@claw/shared-entitlements';
import { resolveTtsVoice } from '@claw/shared-constants';
import { PaygSurface, SpeechUnavailableReason } from '@claw/shared-types';

import { SpeechJobStatus, SpeechProvider } from '../../../common/enums';
import { BusinessException, SpeechProviderError } from '../../../common/errors';
import { MessageRole } from '../../../generated/prisma';
import { SPEECH_JOB_LOCK_TTL_MS, SPEECH_MAX_CHARACTERS } from '../constants/speech.constants';
import { ChatMediaMetricsService } from '../../metrics/services/chat-media-metrics.service';
import { SpeechJobManager } from '../managers/speech-job.manager';
import { SpeechSynthesisManager } from '../managers/speech-synthesis.manager';
import { SpeechJobCancelStore } from '../repositories/speech-job-cancel.store';
import { MessageSpeechService } from '../services/message-speech.service';
import type {
  MessageSpeechStartResult,
  SpeechJobState,
  SpeechProviderRequest,
  SynthesizedAudio,
  TtsVoiceCandidateWire,
} from '../types/speech.types';
import { prepareSpeakableText } from '../utilities/speakable-text.utility';
import { segmentSpeakableText } from '../utilities/speech-segments.utility';

// Progressive "Read aloud" (2026-09-25) end to end at the service boundary,
// with a ledger double that records what the meter saw — RESERVATION,
// CONSUMPTION, RESERVATION_RELEASE — and an in-memory Redis job lock.

const USER = 'user-1';
const MESSAGE_ID = 'msg-1';
const REPLY = 'The **answer** is forty-two. See [the guide](https://docs.example.com/x).';
/** ~1,700 characters: one short first segment and three more. */
const LONG_REPLY = Array.from(
  { length: 40 },
  (_, n) => `Sentence number ${String(n + 1)} is here and it reads fine.`,
).join(' ');
const GEMINI_ROW: TtsVoiceCandidateWire = {
  provider: 'GEMINI',
  modelAlias: 'gemini-2.5-flash-preview-tts',
  timeoutMs: 60_000,
  maxTokens: 16_384,
};
const OPENAI_ROW: TtsVoiceCandidateWire = {
  provider: 'OPENAI',
  modelAlias: 'tts-1',
  timeoutMs: 60_000,
  maxTokens: 16_384,
};
const WAV: SynthesizedAudio = {
  bytes: Buffer.from('RIFF....WAVE'),
  mimeType: 'audio/wav',
  usage: { promptTokens: 21, completionTokens: 740 },
};
const MP3: SynthesizedAudio = { bytes: Buffer.from('ID3...'), mimeType: 'audio/mpeg', usage: null };

/**
 * The clock the specs run on: before OpenAI's speech models close (2027-01-06), so the OpenAI
 * candidates these specs use are still offered whenever the suite runs. Time still passes.
 */
const SPEC_CLOCK_START_MS = Date.UTC(2026, 11, 24, 12);
let clockSpy: MockInstance<typeof Date.now> | null = null;
beforeEach(() => {
  const realStart = Date.now();
  clockSpy = vi
    .spyOn(Date, 'now')
    .mockImplementation(() => SPEC_CLOCK_START_MS + (new Date().getTime() - realStart));
});
afterEach(() => {
  clockSpy?.mockRestore();
});

type LedgerRow = { kind: string; requestId: string; units?: unknown };

type Harness = {
  service: MessageSpeechService;
  ledger: LedgerRow[];
  reserveCredit: Mock;
  finalizeCredit: Mock;
  releaseCredit: Mock;
  providerSynthesize: Mock;
  store: Mock;
  exists: Mock;
  updateMetadata: Mock;
  assertTextToSpeechAccess: Mock;
  acquire: Mock;
  release: Mock;
  jobRuns: MockInstance<SpeechJobManager['run']>;
  metadata: () => Record<string, unknown>;
  speech: () => SpeechJobState;
  /** The fake Redis every "replica" shares (cancel flags live here). */
  redis: FakeRedis;
  /** A cancel store as ANOTHER replica would build it, over the same Redis. */
  replicaCancelStore: () => SpeechJobCancelStore;
  setMetadata: (next: Record<string, unknown>) => void;
  metrics: ChatMediaMetricsService;
  voiceFor: Mock;
  setVoice: (voice: string | null) => void;
};

type FakeRedis = {
  values: Map<string, string>;
  ttls: Map<string, number | undefined>;
  get: Mock;
  set: Mock;
};

function fakeRedis(): FakeRedis {
  const values = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    values,
    ttls,
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    set: vi.fn(async (key: string, value: string, ttlSeconds?: number) => {
      values.set(key, value);
      ttls.set(key, ttlSeconds);
    }),
  };
}

type HarnessOptions = {
  candidates?: TtsVoiceCandidateWire[];
  /** The AUDIO_AUTO speech list image-service serves (default: none). */
  chain?: TtsVoiceCandidateWire[];
  local?: boolean;
  metadata?: Record<string, unknown>;
  content?: string;
  role?: MessageRole;
  threadOwner?: string;
  planAllows?: boolean;
  entitlementsDown?: boolean;
  refuseWith?: (requestId: string) => unknown;
  clamped?: boolean;
  keys?: Partial<Record<SpeechProvider, string | null>>;
  configured?: boolean;
  /** The user's saved read-aloud voice (null = provider defaults). */
  voice?: string | null;
  /** auth-service cannot answer the voice lookup. */
  voiceDown?: boolean;
};

function hold(requestId: string, clamped: boolean): PaygHold {
  return {
    metered: true,
    maxOutputTokens: 16_000,
    clamped,
    reservationId: `res-${requestId}`,
    heldMicroUsd: 1_000,
    availableAfterMicroUsd: 0,
    reason: null,
  };
}

function build(options: HarnessOptions = {}): Harness {
  const ledger: LedgerRow[] = [];
  const reserveCredit = vi.fn(async (input: { requestId: string; surface: PaygSurface }) => {
    const refusal = options.refuseWith?.(input.requestId);
    if (refusal !== undefined) {
      throw refusal;
    }
    expect(input.surface).toBe(PaygSurface.TTS);
    ledger.push({ kind: 'RESERVATION', requestId: input.requestId });
    return hold(input.requestId, options.clamped ?? false);
  });
  const finalizeCredit = vi.fn(async (held: PaygHold, _usage: unknown, units: unknown) => {
    ledger.push({ kind: 'CONSUMPTION', requestId: held.reservationId ?? '', units });
  });
  const releaseCredit = vi.fn(async (held: PaygHold, reason: string) => {
    ledger.push({
      kind: 'RESERVATION_RELEASE',
      requestId: held.reservationId ?? '',
      units: reason,
    });
  });
  const assertTextToSpeechAccess = vi.fn(async () => {
    if (options.planAllows === false) {
      throw new BusinessException('locked', 'PLAN_FEATURE_DISABLED', HttpStatus.FORBIDDEN);
    }
  });
  const accessControl = {
    reserveCredit,
    finalizeCredit,
    releaseCredit,
    assertTextToSpeechAccess,
    hasPlanFeatureFor: vi.fn(async () => {
      if (options.entitlementsDown === true) {
        throw new BusinessException('down', 'ENTITLEMENTS_UNAVAILABLE', 503);
      }
      return options.planAllows !== false;
    }),
  };
  const keys = options.keys ?? {};
  const resolveApiKey = vi.fn(async (provider: SpeechProvider) =>
    provider in keys ? (keys[provider] ?? null) : `key-${provider}`,
  );
  const providerSynthesize = vi.fn(async (_request: SpeechProviderRequest) => WAV);
  const metrics = new ChatMediaMetricsService();
  let savedVoice = options.voice ?? null;
  const voiceFor = vi.fn(async () =>
    options.voiceDown === true
      ? { voice: null, available: false }
      : { voice: savedVoice, available: true },
  );
  const synthesis = new SpeechSynthesisManager(
    { resolve: vi.fn(async () => options.candidates ?? [GEMINI_ROW, OPENAI_ROW]) } as never,
    { resolve: vi.fn(async () => options.chain ?? []) } as never,
    {
      resolveApiKey,
      resolveCredentials: vi.fn(async (provider: SpeechProvider) => {
        const apiKey = await resolveApiKey(provider);
        return apiKey === null ? null : { apiKey, baseUrl: null };
      }),
      // LOCAL (ADR-128) is a container, not a connector: off unless a test asks.
      isConfigured: vi.fn(async (provider: SpeechProvider) =>
        provider === SpeechProvider.LOCAL ? (options.local ?? false) : (options.configured ?? true),
      ),
    } as never,
    { synthesize: providerSynthesize } as never,
    accessControl as never,
    metrics,
  );
  let fileCounter = 0;
  const store = vi.fn(async () => {
    fileCounter += 1;
    return `file-${String(fileCounter)}`;
  });
  const exists = vi.fn(async (): Promise<boolean | null> => true);
  let metadata: Record<string, unknown> = options.metadata ?? { fileIds: [] };
  const updateMetadata = vi.fn(async (_id: string, next: Record<string, unknown>) => {
    metadata = JSON.parse(JSON.stringify(next)) as Record<string, unknown>;
  });
  const messages = {
    findById: vi.fn(async (id: string) =>
      id === MESSAGE_ID
        ? {
            id: MESSAGE_ID,
            threadId: 'thread-1',
            role: options.role ?? MessageRole.ASSISTANT,
            content: options.content ?? REPLY,
            metadata,
          }
        : null,
    ),
    updateMetadata,
  };
  const threads = {
    findById: vi.fn(async () => ({ id: 'thread-1', userId: options.threadOwner ?? USER })),
  };
  const locks = new Map<string, string>();
  let lockCounter = 0;
  const acquire = vi.fn(async (messageId: string): Promise<string | null> => {
    if (locks.has(messageId)) {
      return null;
    }
    lockCounter += 1;
    const token = `token-${String(lockCounter)}`;
    locks.set(messageId, token);
    return token;
  });
  const release = vi.fn(async (messageId: string, token: string) => {
    if (locks.get(messageId) === token) {
      locks.delete(messageId);
    }
  });
  const lock = { acquire, release };
  const fileStore = { store, exists };
  const redis = fakeRedis();
  const replicaCancelStore = (): SpeechJobCancelStore => new SpeechJobCancelStore(redis as never);
  const jobs = new SpeechJobManager(
    messages as never,
    synthesis,
    fileStore as never,
    lock as never,
    replicaCancelStore(),
    metrics,
  );
  const jobRuns = vi.spyOn(jobs, 'run');
  const service = new MessageSpeechService(
    messages as never,
    threads as never,
    accessControl as never,
    synthesis,
    fileStore as never,
    jobs,
    lock as never,
    replicaCancelStore(),
    { voiceFor } as never,
  );
  return {
    service,
    ledger,
    reserveCredit,
    finalizeCredit,
    releaseCredit,
    providerSynthesize,
    store,
    exists,
    updateMetadata,
    assertTextToSpeechAccess,
    acquire,
    release,
    jobRuns,
    metadata: () => metadata,
    speech: () => metadata['speech'] as SpeechJobState,
    redis,
    replicaCancelStore,
    setMetadata: (next: Record<string, unknown>) => {
      metadata = next;
    },
    metrics,
    voiceFor,
    setVoice: (voice: string | null) => {
      savedVoice = voice;
    },
  };
}

/** POST, then wait for the background job it started (if any) to finish. */
async function startAndFinish(harness: Harness): Promise<MessageSpeechStartResult> {
  const result = await harness.service.start(USER, MESSAGE_ID);
  await Promise.all(harness.jobRuns.mock.results.map((entry) => entry.value));
  return result;
}

async function expectCode(promise: Promise<unknown>, code: string, status: number): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(BusinessException);
  const exception = error as BusinessException;
  expect(exception.getStatus()).toBe(status);
  expect(exception.code).toBe(code);
}

function readyState(content: string, fileId: string, generation = 1): SpeechJobState {
  const speakable = prepareSpeakableText(content, SPEECH_MAX_CHARACTERS);
  return {
    version: 2,
    status: SpeechJobStatus.READY,
    contentHash: speakable.contentHash,
    generation,
    startedAt: new Date().toISOString(),
    totalSegments: 1,
    characters: speakable.characters,
    truncated: false,
    segments: [
      {
        index: 0,
        fileId,
        mimeType: 'audio/wav',
        characters: speakable.characters,
        provider: 'GEMINI',
        model: 'gemini-2.5-flash-preview-tts',
      },
    ],
    errorCode: null,
  };
}

describe('MessageSpeechService.start — gates before anything paid', () => {
  it('answers a stranger with the same 404 as a missing message, before any gate', async () => {
    const harness = build({ threadOwner: 'someone-else' });
    await expectCode(harness.service.start(USER, MESSAGE_ID), 'ENTITY_NOT_FOUND', 404);
    await expectCode(harness.service.start(USER, 'missing'), 'ENTITY_NOT_FOUND', 404);
    expect(harness.assertTextToSpeechAccess).not.toHaveBeenCalled();
    expect(harness.acquire).not.toHaveBeenCalled();
    expect(harness.reserveCredit).not.toHaveBeenCalled();
  });

  it('refuses a free plan with 403 PLAN_FEATURE_DISABLED: no lock, no job, no hold', async () => {
    const harness = build({ planAllows: false });
    await expectCode(harness.service.start(USER, MESSAGE_ID), 'PLAN_FEATURE_DISABLED', 403);
    expect(harness.acquire).not.toHaveBeenCalled();
    expect(harness.jobRuns).not.toHaveBeenCalled();
    expect(harness.ledger).toEqual([]);
  });

  it('refuses a user message and a reply with nothing speakable (422)', async () => {
    await expectCode(
      build({ role: MessageRole.USER }).service.start(USER, MESSAGE_ID),
      'TTS_NOTHING_TO_READ',
      422,
    );
    const codeOnly = build({ content: '```\nconst x = 1;\n```' });
    await expectCode(codeOnly.service.start(USER, MESSAGE_ID), 'TTS_NOTHING_TO_READ', 422);
    expect(codeOnly.reserveCredit).not.toHaveBeenCalled();
  });

  it('Redis down: 503, fail closed — no job starts that cannot prove it is the only one', async () => {
    const harness = build();
    harness.acquire.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expectCode(harness.service.start(USER, MESSAGE_ID), 'TTS_FAILED', 503);
    expect(harness.jobRuns).not.toHaveBeenCalled();
    expect(harness.reserveCredit).not.toHaveBeenCalled();
  });
});

describe('MessageSpeechService.start — async, idempotent', () => {
  it('answers 202 GENERATING at once, without waiting on the provider', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    let finishProvider: (audio: SynthesizedAudio) => void = () => {};
    harness.providerSynthesize.mockImplementationOnce(
      async () =>
        new Promise<SynthesizedAudio>((resolve) => {
          finishProvider = resolve;
        }),
    );

    const result = await harness.service.start(USER, MESSAGE_ID);

    expect(result.httpStatus).toBe(202);
    expect(result.body).toEqual({
      status: SpeechJobStatus.GENERATING,
      segments: [],
      totalSegments: 1,
      truncated: false,
      errorCode: null,
    });
    expect(harness.speech().status).toBe(SpeechJobStatus.GENERATING);
    await vi.waitFor(() => {
      expect(harness.providerSynthesize).toHaveBeenCalledTimes(1);
    });
    expect(harness.store).not.toHaveBeenCalled();
    finishProvider(WAV);
    await Promise.all(harness.jobRuns.mock.results.map((entry) => entry.value));
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('two POSTs at once start ONE job and ONE set of holds', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    const [first, second] = await Promise.all([
      harness.service.start(USER, MESSAGE_ID),
      harness.service.start(USER, MESSAGE_ID),
    ]);
    await Promise.all(harness.jobRuns.mock.results.map((entry) => entry.value));

    expect(first.httpStatus).toBe(202);
    expect(second.httpStatus).toBe(202);
    expect(second.body.status).toBe(SpeechJobStatus.GENERATING);
    expect(harness.jobRuns).toHaveBeenCalledTimes(1);
    expect(harness.reserveCredit).toHaveBeenCalledTimes(1);
    expect(harness.ledger.map((row) => row.kind)).toEqual(['RESERVATION', 'CONSUMPTION']);
  });

  it('a POST while a job runs (another replica) reports it and starts nothing', async () => {
    const running: SpeechJobState = {
      ...readyState(REPLY, 'file-a'),
      status: SpeechJobStatus.GENERATING,
      segments: [],
    };
    const harness = build({ metadata: { speech: running } });
    const result = await harness.service.start(USER, MESSAGE_ID);
    expect(result.httpStatus).toBe(202);
    expect(result.body.status).toBe(SpeechJobStatus.GENERATING);
    expect(harness.acquire).not.toHaveBeenCalled();
    expect(harness.jobRuns).not.toHaveBeenCalled();
  });

  it('replays a READY reading of the same text: 200, no lock, no hold, no provider call', async () => {
    const harness = build({ metadata: { speech: readyState(REPLY, 'file-old') } });
    const result = await harness.service.start(USER, MESSAGE_ID);
    expect(result.httpStatus).toBe(200);
    expect(result.body).toMatchObject({
      status: SpeechJobStatus.READY,
      segments: [{ index: 0, fileId: 'file-old', mimeType: 'audio/wav' }],
      totalSegments: 1,
    });
    expect(harness.exists).toHaveBeenCalledWith('file-old', USER);
    expect(harness.acquire).not.toHaveBeenCalled();
    expect(harness.ledger).toEqual([]);
  });

  it('replays a version-1 reading (one fileId, before segmenting) for free', async () => {
    const { contentHash } = prepareSpeakableText(REPLY, SPEECH_MAX_CHARACTERS);
    const harness = build({
      metadata: {
        speech: { fileId: 'file-v1', mimeType: 'audio/wav', contentHash, generation: 1 },
      },
    });
    const result = await harness.service.start(USER, MESSAGE_ID);
    expect(result.httpStatus).toBe(200);
    expect(result.body.segments).toEqual([
      { index: 0, fileId: 'file-v1', mimeType: 'audio/wav', characters: 0 },
    ]);
    expect(harness.reserveCredit).not.toHaveBeenCalled();
  });

  it('re-synthesises under a NEW generation when the stored file is gone', async () => {
    const harness = build({
      candidates: [GEMINI_ROW],
      metadata: { speech: readyState(REPLY, 'file-old', 3) },
    });
    harness.exists.mockResolvedValue(false);
    await startAndFinish(harness);
    const { contentHash } = prepareSpeakableText(REPLY, SPEECH_MAX_CHARACTERS);
    expect(harness.reserveCredit).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: `tts:${MESSAGE_ID}:${contentHash}:g4:seg1:1` }),
    );
    expect(harness.speech().segments.map((segment) => segment.fileId)).toEqual(['file-1']);
  });
});

describe('SpeechJobManager — per segment: reserve → store → record → finalize', () => {
  it('Gemini: reserves tokens, stores a WAV per segment, records metadata, then finalizes', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    await startAndFinish(harness);

    expect(harness.ledger.map((row) => row.kind)).toEqual(['RESERVATION', 'CONSUMPTION']);
    const reserve = harness.reserveCredit.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(reserve).toMatchObject({ userId: USER, provider: 'GEMINI', surface: PaygSurface.TTS });
    expect(reserve['ttsCharacters']).toBeUndefined();
    expect(harness.finalizeCredit).toHaveBeenCalledWith(
      expect.anything(),
      { promptTokens: 21, completionTokens: 740, cachedPromptTokens: 0, reasoningTokens: 0 },
      { toolCalls: 0 },
    );
    expect(harness.providerSynthesize).toHaveBeenCalledWith(
      expect.objectContaining({ maxOutputTokens: 16_000, apiKey: 'key-GEMINI' }),
    );
    expect(harness.store).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER,
        filename: 'reply-msg-1-1.wav',
        mimeType: 'audio/wav',
        transcript: 'The answer is forty-two. See the guide.',
      }),
    );
    const metadata = harness.metadata();
    expect(metadata['fileIds']).toEqual([]);
    expect(harness.speech()).toMatchObject({
      version: 2,
      status: SpeechJobStatus.READY,
      generation: 1,
      totalSegments: 1,
      errorCode: null,
      segments: [{ index: 0, fileId: 'file-1', provider: 'GEMINI' }],
    });
    expect(JSON.stringify(metadata)).not.toContain('RIFF');
    // CONSUMPTION only once the audio is stored AND recorded.
    const finalizedAt = harness.finalizeCredit.mock.invocationCallOrder[0] ?? 0;
    expect(harness.store.mock.invocationCallOrder[0]).toBeLessThan(finalizedAt);
    const recordedAt = harness.updateMetadata.mock.invocationCallOrder[1] ?? Infinity;
    expect(recordedAt).toBeLessThan(finalizedAt);
    expect(harness.releaseCredit).not.toHaveBeenCalled();
  });

  it('OpenAI: each segment reserves and finalizes on ITS characters, zero tokens', async () => {
    const harness = build({ candidates: [OPENAI_ROW], content: LONG_REPLY });
    harness.providerSynthesize.mockResolvedValue(MP3);
    await startAndFinish(harness);

    const segments = segmentSpeakableText(
      prepareSpeakableText(LONG_REPLY, SPEECH_MAX_CHARACTERS).text,
    );
    expect(segments.length).toBeGreaterThan(2);
    const reserved = harness.reserveCredit.mock.calls
      .map((call) => (call[0] as { ttsCharacters: number }).ttsCharacters)
      .sort((left, right) => left - right);
    expect(reserved).toEqual(
      segments.map((segment) => segment.characters).sort((left, right) => left - right),
    );
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(segments.length);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
    expect(harness.speech().segments.map((segment) => segment.index)).toEqual(
      segments.map((segment) => segment.index),
    );
    expect(harness.store).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'reply-msg-1-2.mp3' }),
    );
  });

  it('asks for segment 1 first and never has more than 3 provider calls in flight', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONG_REPLY });
    let inFlight = 0;
    let peak = 0;
    harness.providerSynthesize.mockImplementation(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return WAV;
    });
    await startAndFinish(harness);

    const texts = harness.providerSynthesize.mock.calls.map((call) => call[0].text);
    const segments = segmentSpeakableText(
      prepareSpeakableText(LONG_REPLY, SPEECH_MAX_CHARACTERS).text,
    );
    expect(texts[0]).toBe(segments[0]?.text);
    expect(segments[0]?.characters).toBeLessThanOrEqual(160);
    expect(peak).toBe(3);
    expect(texts).toHaveLength(segments.length);
  });

  it('a timed-out segment is retried ONCE on the same candidate under a new requestId', async () => {
    const harness = build({ candidates: [GEMINI_ROW, OPENAI_ROW] });
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('slow', null, true))
      .mockResolvedValueOnce(WAV);
    await startAndFinish(harness);

    const calls = harness.reserveCredit.mock.calls.map(
      (call) => call[0] as { requestId: string; provider: string },
    );
    expect(calls.map((call) => call.provider)).toEqual(['GEMINI', 'GEMINI']);
    expect(calls[0]?.requestId).toMatch(/:g1:seg1:1$/);
    expect(calls[1]?.requestId).toMatch(/:g1:seg1:2$/);
    expect(harness.releaseCredit).toHaveBeenCalledWith(expect.anything(), 'TIMEOUT');
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('two timeouts on one candidate move on to the next candidate', async () => {
    const harness = build({ candidates: [GEMINI_ROW, OPENAI_ROW] });
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('slow', null, true))
      .mockRejectedValueOnce(new SpeechProviderError('slow', null, true))
      .mockResolvedValueOnce(MP3);
    await startAndFinish(harness);
    const providers = harness.reserveCredit.mock.calls.map(
      (call) => (call[0] as { provider: string }).provider,
    );
    expect(providers).toEqual(['GEMINI', 'GEMINI', 'OPENAI']);
    expect(harness.speech().segments[0]?.provider).toBe('OPENAI');
  });

  it('a provider rejection moves on at once under a distinct requestId', async () => {
    const harness = build();
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('rejected', 400, false))
      .mockResolvedValueOnce(MP3);
    await startAndFinish(harness);
    expect(harness.ledger.map((row) => row.kind)).toEqual([
      'RESERVATION',
      'RESERVATION_RELEASE',
      'RESERVATION',
      'CONSUMPTION',
    ]);
    expect(harness.releaseCredit).toHaveBeenCalledWith(expect.anything(), 'PROVIDER_ERROR');
  });

  it('a failed segment is released and not charged; the others play: PARTIAL', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONG_REPLY });
    const segments = segmentSpeakableText(
      prepareSpeakableText(LONG_REPLY, SPEECH_MAX_CHARACTERS).text,
    );
    const failing = segments[1]?.text;
    harness.providerSynthesize.mockImplementation(async (request: SpeechProviderRequest) => {
      if (request.text === failing) {
        throw new SpeechProviderError('down', 503, false);
      }
      return WAV;
    });
    await startAndFinish(harness);

    const state = harness.speech();
    expect(state.status).toBe(SpeechJobStatus.PARTIAL);
    expect(state.errorCode).toBe('TTS_FAILED');
    expect(state.segments.map((segment) => segment.index)).not.toContain(1);
    expect(state.segments).toHaveLength(segments.length - 1);
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(segments.length - 1);
    const released = harness.ledger.filter((row) => row.kind === 'RESERVATION_RELEASE');
    expect(released).toHaveLength(1);
    expect(released[0]?.requestId).toMatch(/:seg2:1$/);
    expect(
      harness.ledger.some((row) => row.kind === 'CONSUMPTION' && row.requestId.includes(':seg2:')),
    ).toBe(false);
  });

  it('a credit refusal stops every worker: no further holds, FAILED with the PAYG code', async () => {
    const refusal = new BusinessException('no credit', 'PAYG_CREDIT_EXHAUSTED', 402);
    const harness = build({
      candidates: [GEMINI_ROW, OPENAI_ROW],
      content: LONG_REPLY,
      refuseWith: () => refusal,
    });
    await startAndFinish(harness);
    // Three workers each tried their first segment once; none moved to OPENAI or a 4th segment.
    expect(harness.reserveCredit.mock.calls.length).toBeLessThanOrEqual(3);
    const providers = harness.reserveCredit.mock.calls.map(
      (call) => (call[0] as { provider: string }).provider,
    );
    expect(providers.every((provider) => provider === 'GEMINI')).toBe(true);
    expect(harness.providerSynthesize).not.toHaveBeenCalled();
    expect(harness.speech()).toMatchObject({
      status: SpeechJobStatus.FAILED,
      errorCode: 'PAYG_CREDIT_EXHAUSTED',
    });
    expect(harness.release).toHaveBeenCalledTimes(1);
  });

  it('a clamped hold goes back and stops the job, never a cut-off recording', async () => {
    const harness = build({ clamped: true });
    await startAndFinish(harness);
    expect(harness.releaseCredit).toHaveBeenCalledWith(expect.anything(), 'CANCELLED');
    expect(harness.providerSynthesize).not.toHaveBeenCalled();
    expect(harness.speech().errorCode).toBe('PAYG_CREDIT_EXHAUSTED');
  });

  it('a store failure after a PAID call releases that hold: no CONSUMPTION for it', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    try {
      const harness = build({ candidates: [GEMINI_ROW] });
      harness.store.mockRejectedValueOnce(
        new BusinessException('The voice model could not read this reply.', 'TTS_FAILED', 502),
      );
      await startAndFinish(harness);

      expect(harness.ledger.map((row) => row.kind)).toEqual(['RESERVATION', 'RESERVATION_RELEASE']);
      expect(harness.releaseCredit).toHaveBeenCalledWith(expect.anything(), 'CANCELLED');
      expect(harness.speech()).toMatchObject({ status: SpeechJobStatus.FAILED, segments: [] });
      const line = warn.mock.calls
        .map((call) => String(call[0]))
        .find((text) => text.startsWith('ttsSettlement'));
      expect(line).toMatch(/outcome=RELEASED reason=STORE_FAILED/);
      expect(line).not.toContain(USER);
    } finally {
      warn.mockRestore();
    }
  });

  it('logs the settlement by reservation id, never with a user id or a balance', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    try {
      const harness = build({ candidates: [GEMINI_ROW] });
      await startAndFinish(harness);
      const line = log.mock.calls
        .map((call) => String(call[0]))
        .find((text) => text.startsWith('ttsSettlement'));
      expect(line).toMatch(/reservationId=res-tts:msg-1:[0-9a-f]{16}:g1:seg1:1 outcome=FINALIZED$/);
      expect(line).not.toContain(USER);
    } finally {
      log.mockRestore();
    }
  });

  it('starts no paid attempt past the job deadline', async () => {
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const harness = build({ candidates: [GEMINI_ROW], content: LONG_REPLY });
      harness.providerSynthesize.mockImplementation(async () => {
        now += 170_000;
        return WAV;
      });
      await startAndFinish(harness);
      // The first wave (3 workers) started in time; after it the window is gone.
      expect(harness.reserveCredit.mock.calls.length).toBeLessThanOrEqual(3);
      expect(harness.speech().status).not.toBe(SpeechJobStatus.GENERATING);
      expect(harness.release).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  });

  it('no configured voice at all: FAILED TTS_UNAVAILABLE with no hold', async () => {
    const harness = build({
      keys: { [SpeechProvider.GEMINI]: null, [SpeechProvider.OPENAI]: null },
    });
    await startAndFinish(harness);
    expect(harness.reserveCredit).not.toHaveBeenCalled();
    expect(harness.speech()).toMatchObject({
      status: SpeechJobStatus.FAILED,
      errorCode: 'TTS_UNAVAILABLE',
    });
  });

  it('LOCAL is the only voice when no cloud voice is configured, with its fixed voice (ADR-128)', async () => {
    const harness = build({ candidates: [], local: true });
    harness.providerSynthesize.mockResolvedValue(MP3);
    await startAndFinish(harness);
    const requests = harness.providerSynthesize.mock.calls.map(
      (call: unknown[]) => call[0] as SpeechProviderRequest,
    );
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests) {
      expect(request.candidate.provider).toBe(SpeechProvider.LOCAL);
      expect(request.candidate.model).toBe('speaches-ai/Kokoro-82M-v1.0-ONNX');
      expect(request.voice).toBe('af_heart');
    }
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('LOCAL goes AFTER the cloud voices: cloud is tried first, local only on failure', async () => {
    const harness = build({ candidates: [OPENAI_ROW], local: true });
    harness.providerSynthesize.mockImplementation(async (request: SpeechProviderRequest) => {
      if (request.candidate.provider === SpeechProvider.OPENAI) {
        throw new SpeechProviderError('down', 503, false);
      }
      return MP3;
    });
    await startAndFinish(harness);
    const order = harness.providerSynthesize.mock.calls.map(
      (call: unknown[]) => (call[0] as SpeechProviderRequest).candidate.provider,
    );
    expect(order[0]).toBe(SpeechProvider.OPENAI);
    expect(order).toContain(SpeechProvider.LOCAL);
  });

  it('caps a very long reply at 12,000 characters and says so', async () => {
    const long = 'This is a sentence that goes on. '.repeat(500);
    const harness = build({ content: long, candidates: [OPENAI_ROW] });
    harness.providerSynthesize.mockResolvedValue(MP3);
    const result = await startAndFinish(harness);
    expect(result.body.truncated).toBe(true);
    expect(harness.speech().truncated).toBe(true);
    expect(harness.speech().characters).toBeLessThanOrEqual(12_000);
  });
});

// Found live 2026-09-25: Gemini answered 429 in 339 ms with 3 segments in
// flight, OpenAI's fallback was out of quota, and the segment was dropped.
describe('SpeechJobManager — rate limits: wait, retry the same provider, slow down', () => {
  const rateLimited = (hintMs: number | null = null): SpeechProviderError =>
    new SpeechProviderError('busy', 429, false, true, hintMs);

  /** POST, then run every timer (backoff waits) until the job has finished. */
  async function startAndDrain(harness: Harness): Promise<void> {
    await harness.service.start(USER, MESSAGE_ID);
    await vi.runAllTimersAsync();
    await Promise.all(harness.jobRuns.mock.results.map((entry) => entry.value));
  }

  let random: MockInstance<typeof Math.random>;
  beforeEach(() => {
    vi.useFakeTimers({ now: SPEC_CLOCK_START_MS });
    random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => {
    random.mockRestore();
    vi.useRealTimers();
  });

  it('429 then success on the SAME provider: READY, one CONSUMPTION, the 429 released', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    try {
      const harness = build({ candidates: [GEMINI_ROW, OPENAI_ROW] });
      harness.providerSynthesize.mockRejectedValueOnce(rateLimited()).mockResolvedValueOnce(WAV);
      await startAndDrain(harness);

      const calls = harness.reserveCredit.mock.calls.map(
        (call) => call[0] as { requestId: string; provider: string },
      );
      expect(calls.map((call) => call.provider)).toEqual(['GEMINI', 'GEMINI']);
      expect(calls[0]?.requestId).toMatch(/:g1:seg1:1$/);
      expect(calls[1]?.requestId).toMatch(/:g1:seg1:2$/);
      expect(harness.ledger.map((row) => [row.kind, row.requestId.slice(-2)])).toEqual([
        ['RESERVATION', ':1'],
        ['RESERVATION_RELEASE', ':1'],
        ['RESERVATION', ':2'],
        ['CONSUMPTION', ':2'],
      ]);
      expect(harness.releaseCredit).toHaveBeenCalledWith(expect.anything(), 'PROVIDER_ERROR');
      expect(harness.speech().status).toBe(SpeechJobStatus.READY);
      const line = warn.mock.calls
        .map((call) => String(call[0]))
        .find((text) => text.startsWith('ttsAttempt outcome=RATE_LIMITED'));
      expect(line).toMatch(/retry=1\/3 hintMs=null retryInMs=1500$/);
      expect(line).not.toContain(USER);
    } finally {
      warn.mockRestore();
    }
  });

  it("honours the provider's retry hint: no retry before it elapses", async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    harness.providerSynthesize.mockRejectedValueOnce(rateLimited(7_000)).mockResolvedValueOnce(WAV);
    await harness.service.start(USER, MESSAGE_ID);
    await vi.advanceTimersByTimeAsync(6_999);
    expect(harness.providerSynthesize).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(harness.providerSynthesize).toHaveBeenCalledTimes(2);
    await vi.runAllTimersAsync();
    await Promise.all(harness.jobRuns.mock.results.map((entry) => entry.value));
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('after 3 rate-limit retries the walk falls through to the next candidate', async () => {
    const harness = build({ candidates: [GEMINI_ROW, OPENAI_ROW] });
    harness.providerSynthesize
      .mockRejectedValueOnce(rateLimited())
      .mockRejectedValueOnce(rateLimited())
      .mockRejectedValueOnce(rateLimited())
      .mockRejectedValueOnce(rateLimited())
      .mockResolvedValueOnce(MP3);
    await startAndDrain(harness);

    const providers = harness.reserveCredit.mock.calls.map(
      (call) => (call[0] as { provider: string }).provider,
    );
    expect(providers).toEqual(['GEMINI', 'GEMINI', 'GEMINI', 'GEMINI', 'OPENAI']);
    const requestIds = harness.reserveCredit.mock.calls.map(
      (call) => (call[0] as { requestId: string }).requestId,
    );
    expect(new Set(requestIds).size).toBe(5);
    // Four 429s: four releases, none charged; only the OpenAI call is consumed.
    expect(harness.ledger.filter((row) => row.kind === 'RESERVATION_RELEASE')).toHaveLength(4);
    expect(harness.ledger.filter((row) => row.kind === 'CONSUMPTION')).toHaveLength(1);
    expect(harness.speech().segments[0]?.provider).toBe('OPENAI');
  });

  it('a hint longer than the 45 s cap (a spent daily quota) is not waited out: straight to the next candidate', async () => {
    const harness = build({ candidates: [GEMINI_ROW, OPENAI_ROW] });
    harness.providerSynthesize
      .mockRejectedValueOnce(rateLimited(29_808_000))
      .mockResolvedValueOnce(MP3);
    await startAndDrain(harness);
    const providers = harness.reserveCredit.mock.calls.map(
      (call) => (call[0] as { provider: string }).provider,
    );
    expect(providers).toEqual(['GEMINI', 'OPENAI']);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('after the first 429 the job runs ONE call at a time; calls in flight finish', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONG_REPLY });
    const segments = segmentSpeakableText(
      prepareSpeakableText(LONG_REPLY, SPEECH_MAX_CHARACTERS).text,
    );
    const limitedText = segments[1]?.text;
    let limited = false;
    let inFlight = 0;
    let peakBefore = 0;
    const startedBefore = new Set<string>();
    let newSegmentsBesideOthers = 0;
    harness.providerSynthesize.mockImplementation(async (request: SpeechProviderRequest) => {
      if (limited && !startedBefore.has(request.text) && inFlight > 0) {
        newSegmentsBesideOthers += 1;
      }
      if (!limited) {
        startedBefore.add(request.text);
      }
      inFlight += 1;
      peakBefore = limited ? peakBefore : Math.max(peakBefore, inFlight);
      try {
        if (request.text === limitedText && !limited) {
          // 429 after 10 ms, while segments 1 and 3 are still rendering (50 ms).
          await new Promise((resolve) => setTimeout(resolve, 10));
          limited = true;
          throw rateLimited();
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        return WAV;
      } finally {
        inFlight -= 1;
      }
    });
    await startAndDrain(harness);

    expect(peakBefore).toBe(3);
    // Segments 1 and 3 (in flight at the 429) finished; segment 4 started alone.
    expect(startedBefore.size).toBe(3);
    expect(segments.length).toBeGreaterThan(3);
    expect(newSegmentsBesideOthers).toBe(0);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
    expect(harness.speech().segments).toHaveLength(segments.length);
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(segments.length);
  });

  it('never starts a retry that cannot fit the job deadline', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    harness.providerSynthesize.mockImplementation(async () => {
      // The 429 lands with 10 s left: after the store + settle reserve and a
      // 1.5 s wait, nothing is left for an attempt — so no retry starts.
      vi.setSystemTime(Date.now() + 170_000);
      throw rateLimited();
    });
    await startAndDrain(harness);

    expect(harness.reserveCredit).toHaveBeenCalledTimes(1);
    expect(harness.providerSynthesize).toHaveBeenCalledTimes(1);
    expect(harness.finalizeCredit).not.toHaveBeenCalled();
    expect(harness.speech()).toMatchObject({ status: SpeechJobStatus.FAILED, segments: [] });
  });
});

describe('MessageSpeechService — resume and poll', () => {
  it('a stale GENERATING job reads as PARTIAL, and a POST resumes only the missing segments', async () => {
    const segments = segmentSpeakableText(
      prepareSpeakableText(LONG_REPLY, SPEECH_MAX_CHARACTERS).text,
    );
    const speakable = prepareSpeakableText(LONG_REPLY, SPEECH_MAX_CHARACTERS);
    const stale: SpeechJobState = {
      version: 2,
      status: SpeechJobStatus.GENERATING,
      contentHash: speakable.contentHash,
      generation: 2,
      startedAt: new Date(Date.now() - SPEECH_JOB_LOCK_TTL_MS - 1_000).toISOString(),
      totalSegments: segments.length,
      characters: speakable.characters,
      truncated: false,
      segments: [
        {
          index: 0,
          fileId: 'file-kept',
          mimeType: 'audio/wav',
          characters: segments[0]?.characters ?? 0,
          provider: 'GEMINI',
          model: 'gemini-2.5-flash-preview-tts',
        },
      ],
      errorCode: null,
    };
    const harness = build({
      candidates: [GEMINI_ROW],
      content: LONG_REPLY,
      metadata: { speech: stale },
    });

    await expect(harness.service.getState(USER, MESSAGE_ID)).resolves.toMatchObject({
      status: SpeechJobStatus.PARTIAL,
      errorCode: 'TTS_FAILED',
    });

    await startAndFinish(harness);
    const ids = harness.reserveCredit.mock.calls.map(
      (call) => (call[0] as { requestId: string }).requestId,
    );
    expect(ids).toHaveLength(segments.length - 1);
    expect(ids.every((id) => id.includes(':g3:'))).toBe(true);
    expect(ids.some((id) => id.includes(':seg1:'))).toBe(false);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
    expect(harness.speech().segments[0]?.fileId).toBe('file-kept');
  });

  it('GET is owner-only: a stranger gets the same 404 as a missing id', async () => {
    const harness = build({ threadOwner: 'someone-else' });
    await expectCode(harness.service.getState(USER, MESSAGE_ID), 'ENTITY_NOT_FOUND', 404);
    await expectCode(harness.service.getState(USER, 'missing'), 'ENTITY_NOT_FOUND', 404);
  });

  it('GET says NONE before any reading, and NONE when the stored reading is of other text', async () => {
    await expect(build().service.getState(USER, MESSAGE_ID)).resolves.toEqual({
      status: SpeechJobStatus.NONE,
      segments: [],
      totalSegments: 0,
      truncated: false,
      errorCode: null,
    });
    const other = build({ metadata: { speech: readyState('Something else.', 'file-x') } });
    await expect(other.service.getState(USER, MESSAGE_ID)).resolves.toMatchObject({
      status: SpeechJobStatus.NONE,
    });
  });

  it('GET never reserves, locks or calls a provider', async () => {
    const harness = build();
    await harness.service.getState(USER, MESSAGE_ID);
    expect(harness.acquire).not.toHaveBeenCalled();
    expect(harness.reserveCredit).not.toHaveBeenCalled();
    expect(harness.providerSynthesize).not.toHaveBeenCalled();
  });
});

describe('MessageSpeechService.getAvailability', () => {
  it('is available when the plan allows it and a voice is configured', async () => {
    await expect(build().service.getAvailability(USER)).resolves.toEqual({
      available: true,
      reason: null,
    });
  });

  it('names the plan when the plan has no text-to-speech', async () => {
    await expect(build({ planAllows: false }).service.getAvailability(USER)).resolves.toEqual({
      available: false,
      reason: SpeechUnavailableReason.PLAN_DISABLED,
    });
  });

  it('names the missing voice when no candidate provider is configured', async () => {
    await expect(build({ configured: false }).service.getAvailability(USER)).resolves.toEqual({
      available: false,
      reason: SpeechUnavailableReason.NO_VOICE_CONFIGURED,
    });
  });

  it('fails closed when entitlements cannot be read', async () => {
    await expect(build({ entitlementsDown: true }).service.getAvailability(USER)).resolves.toEqual({
      available: false,
      reason: SpeechUnavailableReason.TEMPORARILY_UNAVAILABLE,
    });
  });
});

// ── Owner cancellation (pack §72, ADR-120 addendum "cancellation") ──────────

/** ~3,400 characters: enough segments that some are still queued when the stop lands. */
const LONGER_REPLY = `${LONG_REPLY} ${LONG_REPLY}`;

type ProviderGate = {
  calls: () => number;
  failAll: () => void;
  answerAll: () => void;
};

/** Provider calls after the first `passFirst` wait for the test — or fail when the test says so. */
function gateProvider(harness: Harness, passFirst = 0): ProviderGate {
  const waiting: Array<(audio: SynthesizedAudio) => void> = [];
  const failures: Array<() => void> = [];
  let calls = 0;
  harness.providerSynthesize.mockImplementation(async () => {
    calls += 1;
    return calls <= passFirst ? WAV : held();
  });
  function held(): Promise<SynthesizedAudio> {
    return new Promise<SynthesizedAudio>((resolve, reject) => {
      waiting.push(resolve);
      failures.push(() => reject(new SpeechProviderError('speech returned no audio', 500, false)));
    });
  }
  return {
    calls: () => calls,
    failAll: () => {
      for (const fail of failures.splice(0)) {
        fail();
      }
    },
    answerAll: () => {
      for (const resolve of waiting.splice(0)) {
        resolve(WAV);
      }
    },
  };
}

/** Waits (bounded) for a condition the background job makes true. */
async function until(condition: () => boolean, maxTicks = 100): Promise<void> {
  for (let tick = 0; tick < maxTicks && !condition(); tick += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(condition()).toBe(true);
}

async function jobsDone(harness: Harness): Promise<void> {
  await Promise.all(harness.jobRuns.mock.results.map((entry) => entry.value));
}

function releaseReasons(harness: Harness): unknown[] {
  return harness.ledger.filter((row) => row.kind === 'RESERVATION_RELEASE').map((row) => row.units);
}

describe('MessageSpeechService.cancel — the owner stops a reading', () => {
  it('a stop read before the first segment: no hold, no provider call, CANCELLED', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    // Written by ANOTHER replica's store over the shared Redis (generation 1 is next).
    await harness.replicaCancelStore().request(MESSAGE_ID, 1);

    await startAndFinish(harness);

    expect(harness.reserveCredit).not.toHaveBeenCalled();
    expect(harness.providerSynthesize).not.toHaveBeenCalled();
    expect(harness.ledger).toEqual([]);
    expect(harness.speech()).toMatchObject({ status: SpeechJobStatus.CANCELLED, errorCode: null });
    expect(harness.release).toHaveBeenCalled();
  });

  it('a stop while the credit is being reserved: no vendor call, no charge, the hold released', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONGER_REPLY });
    const reserve = harness.reserveCredit.getMockImplementation();
    let open = (): void => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    harness.reserveCredit.mockImplementation(async (input) => {
      await gate;
      return reserve?.(input);
    });
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => harness.reserveCredit.mock.calls.length === 3);

    // Answered before the watcher's next tick: only a fresh read after the reserve can see it.
    await harness.service.cancel(USER, MESSAGE_ID);
    open();
    await jobsDone(harness);

    expect(harness.providerSynthesize).not.toHaveBeenCalled();
    expect(harness.finalizeCredit).not.toHaveBeenCalled();
    expect(harness.store).not.toHaveBeenCalled();
    expect(releaseReasons(harness)).toEqual(['CANCELLED', 'CANCELLED', 'CANCELLED']);
    expect(harness.reserveCredit).toHaveBeenCalledTimes(3);
    expect(harness.speech()).toMatchObject({ status: SpeechJobStatus.CANCELLED, errorCode: null });
  });

  it('a stop while the voice vendor is working: what it made is stored and charged once, on measured units', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    const gate = gateProvider(harness);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => gate.calls() === 1);

    const body = await harness.service.cancel(USER, MESSAGE_ID);
    expect(body.status).toBe(SpeechJobStatus.CANCELLED);

    gate.answerAll();
    await jobsDone(harness);

    expect(harness.store).toHaveBeenCalledTimes(1);
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.releaseCredit).not.toHaveBeenCalled();
    // Its only part landed, so the reading is complete.
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
    expect(harness.speech().segments.map((segment) => segment.fileId)).toEqual(['file-1']);
  });

  it('charges every part that had left for the vendor, and never one that had not', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONGER_REPLY });
    const gate = gateProvider(harness, 1);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => harness.finalizeCredit.mock.calls.length === 1 && gate.calls() === 4);

    await harness.service.cancel(USER, MESSAGE_ID);
    gate.answerAll();
    await jobsDone(harness);

    // Segment 1 was done, 2-4 were with the vendor: 4 charged. The rest never started.
    expect(harness.speech().totalSegments).toBeGreaterThan(4);
    expect(harness.reserveCredit).toHaveBeenCalledTimes(4);
    expect(harness.providerSynthesize).toHaveBeenCalledTimes(4);
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(4);
    expect(releaseReasons(harness)).toEqual([]);
    expect(harness.speech().segments.map((segment) => segment.index)).toEqual([0, 1, 2, 3]);
    expect(harness.speech().status).toBe(SpeechJobStatus.CANCELLED);
  });

  it('a stop seen by the watcher leaves the vendor call running; a vendor failure after it costs nothing', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    const gate = gateProvider(harness);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => gate.calls() === 1);

    await harness.replicaCancelStore().request(MESSAGE_ID, 1);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    gate.failAll();
    await jobsDone(harness);

    expect(harness.finalizeCredit).not.toHaveBeenCalled();
    expect(releaseReasons(harness)).toEqual(['CANCELLED']);
    // Never retried on the same or the next candidate.
    expect(harness.providerSynthesize).toHaveBeenCalledTimes(1);
    expect(harness.speech().status).toBe(SpeechJobStatus.CANCELLED);
  });

  it('a part we could not store after a stop costs nothing', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    harness.store.mockRejectedValueOnce(
      new BusinessException('The voice model could not read this reply.', 'TTS_FAILED', 502),
    );
    const gate = gateProvider(harness);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => gate.calls() === 1);
    await harness.service.cancel(USER, MESSAGE_ID);
    gate.answerAll();
    await jobsDone(harness);

    expect(harness.finalizeCredit).not.toHaveBeenCalled();
    expect(releaseReasons(harness)).toEqual(['CANCELLED']);
  });

  it('a POST while the stopped job winds down answers 409; after it, a POST resumes the missing segments', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONGER_REPLY });
    const gate = gateProvider(harness, 1);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => harness.finalizeCredit.mock.calls.length === 1 && gate.calls() === 4);
    await harness.service.cancel(USER, MESSAGE_ID);

    await expectCode(harness.service.start(USER, MESSAGE_ID), 'TTS_CANCEL_PENDING', 409);

    gate.answerAll();
    await jobsDone(harness);
    harness.providerSynthesize.mockImplementation(async () => WAV);
    const resumed = await startAndFinish(harness);

    expect(resumed.httpStatus).toBe(202);
    const total = segmentSpeakableText(
      prepareSpeakableText(LONGER_REPLY, SPEECH_MAX_CHARACTERS).text,
    ).length;
    const secondRun = harness.reserveCredit.mock.calls
      .slice(4)
      .map((call) => (call[0] as { requestId: string }).requestId);
    // The four parts made and paid for in the first run are not made again.
    expect(secondRun).toHaveLength(total - 4);
    expect(secondRun.every((id) => id.includes(':g2:'))).toBe(true);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
    expect(harness.speech().segments[0]?.fileId).toBe('file-1');
  });

  it('after a finished reading it is a no-op: READY stays, no flag, nothing paid', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    await startAndFinish(harness);
    const ledgerBefore = [...harness.ledger];

    await expect(harness.service.cancel(USER, MESSAGE_ID)).resolves.toMatchObject({
      status: SpeechJobStatus.READY,
    });
    expect(harness.redis.set).not.toHaveBeenCalled();
    expect(harness.ledger).toEqual(ledgerBefore);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('is idempotent: a second stop answers CANCELLED again and writes nothing', async () => {
    const harness = build({ candidates: [GEMINI_ROW], content: LONGER_REPLY });
    const gate = gateProvider(harness);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => gate.calls() === 3);
    await harness.service.cancel(USER, MESSAGE_ID);
    gate.answerAll();
    await jobsDone(harness);
    const writes = harness.updateMetadata.mock.calls.length;

    await expect(harness.service.cancel(USER, MESSAGE_ID)).resolves.toMatchObject({
      status: SpeechJobStatus.CANCELLED,
    });
    expect(harness.redis.set).toHaveBeenCalledTimes(1);
    expect(harness.updateMetadata).toHaveBeenCalledTimes(writes);
  });

  it('with nothing to stop (NONE) it answers NONE and sets no flag', async () => {
    const harness = build();
    await expect(harness.service.cancel(USER, MESSAGE_ID)).resolves.toMatchObject({
      status: SpeechJobStatus.NONE,
    });
    expect(harness.redis.set).not.toHaveBeenCalled();
  });

  it('is owner-only: a stranger gets the same 404 as a missing id, and nothing is flagged', async () => {
    const harness = build({ threadOwner: 'someone-else' });
    await expectCode(harness.service.cancel(USER, MESSAGE_ID), 'ENTITY_NOT_FOUND', 404);
    await expectCode(harness.service.cancel(USER, 'missing'), 'ENTITY_NOT_FOUND', 404);
    expect(harness.redis.set).not.toHaveBeenCalled();
  });

  it('Redis down: 503 and the reading stays GENERATING — a stop is never claimed that cannot reach the job', async () => {
    const generating: SpeechJobState = {
      ...readyState(REPLY, 'unused'),
      status: SpeechJobStatus.GENERATING,
      segments: [],
    };
    const harness = build({ metadata: { speech: generating } });
    harness.redis.set.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expectCode(harness.service.cancel(USER, MESSAGE_ID), 'TTS_FAILED', 503);
    expect(harness.speech().status).toBe(SpeechJobStatus.GENERATING);
  });

  it('flags the generation it stops, with the job-lock TTL, so a later generation is never cancelled', async () => {
    const generating: SpeechJobState = {
      ...readyState(REPLY, 'unused', 4),
      status: SpeechJobStatus.GENERATING,
      segments: [],
    };
    const harness = build({ metadata: { speech: generating } });
    await harness.service.cancel(USER, MESSAGE_ID);

    const key = `claw:chat:speech:cancel:${MESSAGE_ID}:4`;
    expect([...harness.redis.values.keys()]).toEqual([key]);
    expect(harness.redis.ttls.get(key)).toBe(Math.ceil(SPEECH_JOB_LOCK_TTL_MS / 1_000));
    await expect(harness.replicaCancelStore().isRequested(MESSAGE_ID, 5)).resolves.toBe(false);
  });

  it('a job never writes over a newer generation that took the reply meanwhile', async () => {
    const harness = build({ candidates: [GEMINI_ROW] });
    const gate = gateProvider(harness);
    await harness.service.start(USER, MESSAGE_ID);
    await until(() => gate.calls() === 1);
    const newer = { ...harness.speech(), generation: 7, status: SpeechJobStatus.READY };
    harness.setMetadata({ speech: newer });

    gate.answerAll();
    await jobsDone(harness);

    expect(harness.speech()).toMatchObject({ generation: 7, status: SpeechJobStatus.READY });
  });
});

describe('MessageSpeechService — the saved voice (voice picker)', () => {
  it('every speech provider chat-service can call has a voice catalog and a default', () => {
    // LOCAL has one fixed voice owned by the manager (LOCAL_TTS_VOICE); xAI and OpenRouter voices are
    // handled by `speechVoiceFor` (no picker catalog: the picker offers Gemini and OpenAI voices).
    const pickerless = new Set([
      SpeechProvider.LOCAL,
      SpeechProvider.GROK,
      SpeechProvider.OPENROUTER,
    ]);
    for (const provider of Object.values(SpeechProvider).filter((p) => !pickerless.has(p))) {
      expect(resolveTtsVoice(provider, null)).toEqual(expect.any(String));
    }
  });

  it("reads with the user's Gemini voice, and OpenAI's default voice on OpenAI", async () => {
    const harness = build({ voice: 'Puck' });
    harness.providerSynthesize.mockImplementation(async (request: SpeechProviderRequest) => {
      if (request.candidate.provider === SpeechProvider.GEMINI) {
        throw new SpeechProviderError('rejected', 400, false);
      }
      return MP3;
    });
    await startAndFinish(harness);
    const calls = harness.providerSynthesize.mock.calls.map((call: unknown[]) => {
      const request = call[0] as SpeechProviderRequest;
      return [request.candidate.provider, request.voice];
    });
    expect(calls).toContainEqual([SpeechProvider.GEMINI, 'Puck']);
    expect(calls).toContainEqual([SpeechProvider.OPENAI, 'alloy']);
    expect(harness.speech().voice).toBe('Puck');
    expect(harness.speech().segments[0]?.voice).toBe('alloy');
  });

  it('no saved voice: each provider reads with its default', async () => {
    const harness = build();
    await startAndFinish(harness);
    const request = harness.providerSynthesize.mock.calls[0]?.[0] as SpeechProviderRequest;
    expect(request.voice).toBe('Kore');
    expect(harness.speech().voice).toBeNull();
  });

  it('the same voice replays for free; another voice is a NEW reading, not a replay', async () => {
    const harness = build({ voice: 'Puck' });
    await startAndFinish(harness);
    const firstGeneration = harness.speech().generation;
    const reserved = harness.reserveCredit.mock.calls.length;

    const replay = await harness.service.start(USER, MESSAGE_ID);
    expect(replay.httpStatus).toBe(HttpStatus.OK);
    expect(harness.reserveCredit.mock.calls.length).toBe(reserved);

    harness.setVoice('Charon');
    const fresh = await startAndFinish(harness);
    expect(fresh.httpStatus).toBe(HttpStatus.ACCEPTED);
    expect(harness.speech().generation).toBe(firstGeneration + 1);
    expect(harness.speech().voice).toBe('Charon');
    expect(harness.reserveCredit.mock.calls.length).toBeGreaterThan(reserved);
    const last = harness.providerSynthesize.mock.calls.at(-1)?.[0] as SpeechProviderRequest;
    expect(last.voice).toBe('Charon');
  });

  it('a reading from before the picker (no voice stored) still replays for a user with no voice', async () => {
    const harness = build({ metadata: { speech: readyState(REPLY, 'file-old') } });
    const result = await harness.service.start(USER, MESSAGE_ID);
    expect(result.httpStatus).toBe(HttpStatus.OK);
    expect(harness.reserveCredit).not.toHaveBeenCalled();
  });

  it('auth-service down: the stored reading keeps its voice and still replays for free', async () => {
    const stored = { ...readyState(REPLY, 'file-old'), voice: 'Puck' };
    const harness = build({ metadata: { speech: stored }, voiceDown: true });
    const result = await harness.service.start(USER, MESSAGE_ID);
    expect(result.httpStatus).toBe(HttpStatus.OK);
    expect(harness.reserveCredit).not.toHaveBeenCalled();
  });

  it('GET and cancel never look the voice up (the poll stays cheap)', async () => {
    const harness = build({ voice: 'Puck' });
    await harness.service.getState(USER, MESSAGE_ID);
    await harness.service.cancel(USER, MESSAGE_ID);
    expect(harness.voiceFor).not.toHaveBeenCalled();
  });
});

describe('Read-aloud metrics', () => {
  it('counts segment attempts by provider and outcome, the job status, and time to first segment', async () => {
    const harness = build();
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('rejected', 400, false))
      .mockResolvedValue(MP3);
    await startAndFinish(harness);
    const text = harness.metrics.render();
    expect(text).toContain(
      'claw_chat_tts_segment_attempts_total{provider="gemini",outcome="failed"} 1',
    );
    expect(text).toContain(
      'claw_chat_tts_segment_attempts_total{provider="openai",outcome="succeeded"} 1',
    );
    expect(text).toContain('claw_chat_tts_jobs_total{status="ready"} 1');
    expect(text).toContain('claw_chat_tts_first_segment_seconds_count{provider="openai"} 1');
    expect(text).toContain('claw_chat_tts_job_duration_seconds_count{status="ready"} 1');
    expect(text).not.toContain(USER);
    expect(text).not.toContain(MESSAGE_ID);
  });

  it('counts a credit refusal as refused and the job as failed', async () => {
    const harness = build({
      refuseWith: () =>
        new BusinessException('no credit', 'PAYG_CREDIT_EXHAUSTED', HttpStatus.PAYMENT_REQUIRED),
    });
    await startAndFinish(harness);
    const text = harness.metrics.render();
    expect(text).toContain(
      'claw_chat_tts_segment_attempts_total{provider="gemini",outcome="refused"} 1',
    );
    expect(text).toContain('claw_chat_tts_jobs_total{status="failed"} 1');
  });
});

// "Read aloud" on the AUDIO_AUTO speech list (2026-12-24): Grok, ElevenLabs through OpenRouter, then Google.
describe('Read aloud on the AUDIO_AUTO speech list', () => {
  const GROK_ROW: TtsVoiceCandidateWire = {
    provider: 'GROK',
    modelAlias: 'grok-tts',
    timeoutMs: 180_000,
    maxTokens: 16_384,
  };
  const ELEVEN_ROW: TtsVoiceCandidateWire = {
    provider: 'OPENROUTER',
    modelAlias: 'elevenlabs/eleven-v4-turbo',
    timeoutMs: 180_000,
    maxTokens: 16_384,
  };
  const GEMINI_38_ROW: TtsVoiceCandidateWire = {
    provider: 'GEMINI',
    modelAlias: 'gemini-3.8-flash-tts',
    timeoutMs: 180_000,
    maxTokens: 16_384,
  };
  const CHAIN = [GROK_ROW, ELEVEN_ROW, GEMINI_38_ROW];
  const providersCalled = (harness: Harness): string[] =>
    harness.providerSynthesize.mock.calls.map(
      (call: unknown[]) => (call[0] as SpeechProviderRequest).candidate.provider,
    );

  it('an empty TTS_VOICE list reads with the chain: Grok first, one charge on its characters', async () => {
    const harness = build({ candidates: [], chain: CHAIN });
    harness.providerSynthesize.mockResolvedValue(MP3);
    await startAndFinish(harness);

    expect(providersCalled(harness)).toEqual([SpeechProvider.GROK]);
    expect(harness.reserveCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'GROK',
        model: 'grok-tts',
        ttsCharacters: expect.any(Number),
      }),
    );
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.speech().status).toBe(SpeechJobStatus.READY);
  });

  it('a Grok failure falls to ElevenLabs: the failed hold is released, ONE charge in all', async () => {
    const harness = build({ candidates: [], chain: CHAIN });
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('down', 503, false))
      .mockResolvedValueOnce(MP3);
    await startAndFinish(harness);

    expect(providersCalled(harness)).toEqual([SpeechProvider.GROK, SpeechProvider.OPENROUTER]);
    expect(harness.ledger.map((row) => row.kind)).toEqual([
      'RESERVATION',
      'RESERVATION_RELEASE',
      'RESERVATION',
      'CONSUMPTION',
    ]);
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(1);
  });

  it('Google answers only after Grok and ElevenLabs both failed, and is metered in tokens', async () => {
    const harness = build({ candidates: [], chain: CHAIN });
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('down', 503, false))
      .mockRejectedValueOnce(new SpeechProviderError('down', 503, false))
      .mockResolvedValueOnce(WAV);
    await startAndFinish(harness);

    expect(providersCalled(harness)).toEqual([
      SpeechProvider.GROK,
      SpeechProvider.OPENROUTER,
      SpeechProvider.GEMINI,
    ]);
    expect(harness.finalizeCredit).toHaveBeenCalledTimes(1);
    expect(harness.releaseCredit).toHaveBeenCalledTimes(2);
  });

  it('a TTS_VOICE list of closing OpenAI models only keeps its order and gets the chain behind it', async () => {
    const harness = build({ candidates: [OPENAI_ROW], chain: CHAIN });
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('down', 503, false))
      .mockResolvedValueOnce(MP3);
    await startAndFinish(harness);

    expect(providersCalled(harness)).toEqual([SpeechProvider.OPENAI, SpeechProvider.GROK]);
  });

  it("an admin's own TTS_VOICE order decides: the chain is not added behind it", async () => {
    const harness = build({ candidates: [GEMINI_ROW], chain: CHAIN });
    harness.providerSynthesize.mockRejectedValue(new SpeechProviderError('down', 503, false));
    await startAndFinish(harness);

    expect(new Set(providersCalled(harness))).toEqual(new Set([SpeechProvider.GEMINI]));
  });

  it('after OpenAI closes (2027-01-06) an OpenAI row is never called, the chain serves', async () => {
    clockSpy?.mockRestore();
    clockSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2027, 0, 7));
    const harness = build({ candidates: [OPENAI_ROW], chain: CHAIN });
    harness.providerSynthesize.mockResolvedValue(MP3);
    await startAndFinish(harness);

    expect(providersCalled(harness)).toEqual([SpeechProvider.GROK]);
  });

  it("keeps the user's picked voice: the provider that owns it goes first", async () => {
    const harness = build({ candidates: [], chain: CHAIN, voice: 'Puck' });
    harness.providerSynthesize.mockResolvedValue(WAV);
    await startAndFinish(harness);

    expect(providersCalled(harness)).toEqual([SpeechProvider.GEMINI]);
    const request = harness.providerSynthesize.mock.calls[0]?.[0] as SpeechProviderRequest;
    expect(request.voice).toBe('Puck');
  });

  it('Grok and ElevenLabs each read with their default voice', async () => {
    const harness = build({ candidates: [], chain: CHAIN, voice: null });
    harness.providerSynthesize
      .mockRejectedValueOnce(new SpeechProviderError('down', 503, false))
      .mockResolvedValueOnce(MP3);
    await startAndFinish(harness);

    const voices = harness.providerSynthesize.mock.calls.map(
      (call: unknown[]) => (call[0] as SpeechProviderRequest).voice,
    );
    expect(voices).toEqual(['eve', 'sarah']);
  });

  it('is available when only the chain has a configured voice', async () => {
    const harness = build({ candidates: [], chain: CHAIN });

    expect(await harness.service.getAvailability(USER)).toEqual({ available: true, reason: null });
  });

  it('is unavailable when nothing is listed and no chain answers', async () => {
    const harness = build({ candidates: [], chain: [] });

    expect((await harness.service.getAvailability(USER)).available).toBe(false);
  });
});
