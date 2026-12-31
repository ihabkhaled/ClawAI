import { LiveChunkOutcome } from '../../../../common/enums/live-chunk-outcome.enum';
import { LiveStreamEventType } from '../../../../common/enums/live-stream-event-type.enum';
import { LiveMode, LiveSourceKind } from '../../../../generated/prisma';
import { LeaseLostError } from '../../errors/processing.errors';
import { createRunMemory } from '../../utilities/run-memory.utility';
import { TranscriptManager } from '../transcript.manager';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const context = {
  lease: { runId: 'run-1', generation: 1 },
  streamId: 'st1',
  mode: LiveMode.AUDIO,
  sourceKind: LiveSourceKind.FIXTURE,
  sourceUrl: 'fixture:live-demo',
  declaredHost: null,
  startedAt: new Date(),
};
const chunk = { wav: Buffer.from('RIFF'), startAt: 60_000, endAt: 66_000 };
const sttReply = {
  text: ' Hello world ',
  language: 'en',
  provider: 'GEMINI',
  model: 'flash',
  durationSeconds: 6,
  costMicroUsd: 12,
  costKnown: true,
  noSpeech: false,
};

describe('TranscriptManager', () => {
  const tx = {
    liveProcessingRun: { update: vi.fn().mockResolvedValue({ id: 'run-1' }) },
    liveTranscriptSegment: { create: vi.fn() },
    liveProviderCost: { upsert: vi.fn() },
    liveFeedEvent: { upsert: vi.fn() },
  };
  const stt = { transcribe: vi.fn() };
  const writer = {
    commit: vi.fn((_lease: unknown, fn: (client: unknown) => Promise<unknown>) =>
      fn(prismaDouble(tx)),
    ),
  };
  const events = { emit: vi.fn() };
  const runs = { recordProviderCosts: vi.fn().mockResolvedValue(undefined) };
  const manager = new TranscriptManager(
    stt as never,
    writer as never,
    events as never,
    runs as never,
  );
  const heard = (reply: unknown, failedAttempts: unknown[] = []) => ({ reply, failedAttempts });

  beforeEach(() => vi.clearAllMocks());

  const billed = {
    provider: 'GEMINI',
    model: 'flash',
    reason: 'TRUNCATED',
    durationSeconds: 6,
    inputTokens: 200,
    outputTokens: 5,
    costMicroUsd: 41,
    costKnown: true,
  };

  it('books every billed attempt before the commit, also when the chunk becomes a gap', async () => {
    stt.transcribe.mockResolvedValueOnce(heard(null, [billed, { ...billed, costMicroUsd: 28 }]));

    const result = await manager.handleChunk(context, createRunMemory(0), chunk);

    expect(result.outcome).toBe(LiveChunkOutcome.GAP);
    const rows = runs.recordProviderCosts.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(rows).toMatchObject([
      { runId: 'run-1', stage: 'STT', succeeded: false, costMicroUsd: 41, units: 6 },
      { runId: 'run-1', stage: 'STT', succeeded: false, costMicroUsd: 28 },
    ]);
    expect(new Set(rows.map((row) => row['idempotencyKey'])).size).toBe(2);
    expect(String(rows[0]?.['idempotencyKey'])).toMatch(/^stt-failed:run-1:60000:/u);
  });

  it('a cost that cannot be written never loses the caption', async () => {
    stt.transcribe.mockResolvedValueOnce(heard(sttReply, [billed]));
    runs.recordProviderCosts.mockRejectedValueOnce(new Error('database down'));
    tx.liveProcessingRun.update.mockResolvedValueOnce({ nextSegmentSeq: 5 });
    tx.liveTranscriptSegment.create.mockResolvedValueOnce({ id: 'seg-4' });

    const result = await manager.handleChunk(context, createRunMemory(0), chunk);

    expect(result.outcome).toBe(LiveChunkOutcome.TEXT);
  });

  it('commits a segment with the run seq, its STT cost (stt:<run>:<seq>) and a CAPTION', async () => {
    stt.transcribe.mockResolvedValueOnce(heard(sttReply));
    tx.liveProcessingRun.update.mockResolvedValueOnce({ nextSegmentSeq: 5 });
    tx.liveTranscriptSegment.create.mockResolvedValueOnce({ id: 'seg-4' });
    const memory = createRunMemory(0);
    const result = await manager.handleChunk(context, memory, chunk);
    expect(stt.transcribe).toHaveBeenCalledWith(chunk.wav, 'live:run-1:60000');
    expect(result.outcome).toBe(LiveChunkOutcome.TEXT);
    expect(tx.liveProcessingRun.update.mock.calls[0]?.[0].data).toEqual({
      nextSegmentSeq: { increment: 1 },
      checkpointAt: 66_000n,
    });
    expect(tx.liveTranscriptSegment.create.mock.calls[0]?.[0].data).toMatchObject({
      runId: 'run-1',
      seq: 4,
      startAt: 60_000n,
      endAt: 66_000n,
      text: 'Hello world',
    });
    const booked = runs.recordProviderCosts.mock.calls[0]?.[0] as Record<string, unknown>[];
    expect(booked).toMatchObject([
      { runId: 'run-1', stage: 'STT', costMicroUsd: 12, succeeded: true, estimated: false },
    ]);
    // The commit writes the same key again, so the call is booked exactly once.
    expect(tx.liveProviderCost.upsert.mock.calls[0]?.[0]).toMatchObject({
      where: { idempotencyKey: booked[0]?.['idempotencyKey'] },
      create: { stage: 'STT', costMicroUsd: 12n },
    });
    expect(String(booked[0]?.['idempotencyKey'])).toMatch(/^stt:run-1:c60000:/u);
    // Caption latency (speech end → commit) is recorded for the admin p95.
    expect(tx.liveProviderCost.upsert.mock.calls[0]?.[0].create.latencyMs).toBeGreaterThan(0);
    expect(events.emit.mock.calls[0]?.[0][0]).toMatchObject({
      type: LiveStreamEventType.CAPTION,
      startAt: 60_000,
      endAt: 66_000,
      data: { seq: 4, text: 'Hello world' },
    });
    expect(memory.recent).toHaveLength(1);
    expect(memory.pendingTranscriptMs).toBe(6000);
    expect(memory.pendingFirst?.seq).toBe(4);
    expect(memory.lastSpeechEndAt).toBe(66_000);
  });

  it('records no speech as a silence: checkpoint + cost, no segment, no caption', async () => {
    stt.transcribe.mockResolvedValueOnce(heard({ ...sttReply, text: '', noSpeech: true }));
    const memory = createRunMemory(0);
    const result = await manager.handleChunk(context, memory, chunk);
    expect(result).toEqual({ outcome: LiveChunkOutcome.SILENCE, line: null });
    expect(tx.liveTranscriptSegment.create).not.toHaveBeenCalled();
    expect(tx.liveProviderCost.upsert.mock.calls[0]?.[0].where.idempotencyKey).toMatch(
      /^stt:run-1:c60000:/u,
    );
    expect(runs.recordProviderCosts).toHaveBeenCalledTimes(1);
    expect(events.emit).not.toHaveBeenCalled();
    expect(memory.lastMediaAt).toBe(66_000);
    expect(memory.lastSpeechEndAt).toBeNull();
  });

  it.each([
    ['a caption', sttReply],
    ['a silence', { ...sttReply, text: '', noSpeech: true }],
  ])(
    'books the cost of %s before the commit, so a lost lease never loses it',
    async (_n, reply) => {
      stt.transcribe.mockResolvedValueOnce(heard(reply));
      writer.commit.mockRejectedValueOnce(new LeaseLostError());

      await expect(manager.handleChunk(context, createRunMemory(0), chunk)).rejects.toBeInstanceOf(
        LeaseLostError,
      );

      expect(runs.recordProviderCosts).toHaveBeenCalledTimes(1);
      expect(runs.recordProviderCosts.mock.calls[0]?.[0]).toMatchObject([
        { runId: 'run-1', stage: 'STT', costMicroUsd: 12, succeeded: true, units: 6 },
      ]);
      expect(events.emit).not.toHaveBeenCalled();
    },
  );

  it('two workers that both heard a chunk book two calls, under two keys', async () => {
    tx.liveProcessingRun.update.mockResolvedValue({ nextSegmentSeq: 1 });
    tx.liveTranscriptSegment.create.mockResolvedValue({ id: 'seg-0' });
    stt.transcribe.mockResolvedValue(heard(sttReply));

    await manager.handleChunk(context, createRunMemory(0), chunk);
    await manager.handleChunk(context, createRunMemory(0), chunk);

    const keys = runs.recordProviderCosts.mock.calls.map((call) => call[0][0].idempotencyKey);
    expect(new Set(keys).size).toBe(2);
    stt.transcribe.mockReset();
  });

  it('flags the estimate of a call that never answered', async () => {
    stt.transcribe.mockResolvedValueOnce(
      heard(null, [{ ...billed, reason: 'TIMEOUT', estimated: true }, billed]),
    );

    await manager.handleChunk(context, createRunMemory(0), chunk);

    expect(runs.recordProviderCosts.mock.calls[0]?.[0]).toMatchObject([
      { estimated: true, succeeded: false },
      { estimated: false, succeeded: false },
    ]);
  });

  it('marks a GAP when STT fails after retries (never invents text)', async () => {
    stt.transcribe.mockResolvedValueOnce(heard(null));
    const result = await manager.handleChunk(context, createRunMemory(0), chunk);
    expect(result.outcome).toBe(LiveChunkOutcome.GAP);
    expect(tx.liveFeedEvent.upsert.mock.calls[0]?.[0].create).toMatchObject({
      eventKey: 'gap:60000',
      kind: 'GAP',
    });
    expect(tx.liveTranscriptSegment.create).not.toHaveBeenCalled();
  });

  it('keeps only the last 90 s of transcript in memory', async () => {
    const memory = createRunMemory(0);
    memory.recent = [{ id: 'old', seq: 0, startAt: 0, endAt: 6000, text: 'old', language: 'en' }];
    stt.transcribe.mockResolvedValueOnce(heard(sttReply));
    tx.liveProcessingRun.update.mockResolvedValueOnce({ nextSegmentSeq: 2 });
    tx.liveTranscriptSegment.create.mockResolvedValueOnce({ id: 'seg-1' });
    await manager.handleChunk(context, memory, { ...chunk, startAt: 200_000, endAt: 206_000 });
    expect(memory.recent.map((l) => l.id)).toEqual(['seg-1']);
  });

  it('detects the spoken language when the speech model reports none, and remembers it', async () => {
    tx.liveProcessingRun.update.mockResolvedValue({ nextSegmentSeq: 1 });
    tx.liveTranscriptSegment.create.mockResolvedValue({ id: 'seg-0' });
    const memory = createRunMemory(0);
    stt.transcribe.mockResolvedValueOnce(
      heard({ ...sttReply, text: 'السلام عليكم', language: null }),
    );
    await manager.handleChunk(context, memory, chunk);
    expect(tx.liveTranscriptSegment.create.mock.calls[0]?.[0].data.language).toBe('ar');
    expect(events.emit.mock.calls[0]?.[0][0].data.language).toBe('ar');
    expect(memory.spokenLanguage).toBe('ar');

    // A Latin aside in an Arabic stream is not called Arabic.
    stt.transcribe.mockResolvedValueOnce(heard({ ...sttReply, text: 'OK', language: null }));
    await manager.handleChunk(context, memory, chunk);
    expect(tx.liveTranscriptSegment.create.mock.calls[1]?.[0].data.language).toBeNull();
  });
});
