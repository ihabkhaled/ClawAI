import { describe, expect, it, vi } from 'vitest';

import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import type { HighlightClipSpeechRequest } from '../../render/types/highlight-clip-speech.types';
import { HighlightClipSpeechManager } from '../managers/highlight-clip-speech.manager';
import { HighlightAssetManager } from '../managers/highlight-asset.manager';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import { HighlightAnalysisRepository } from '../repositories/highlight-analysis.repository';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';
import { AnalysisWorld, JOB_ID } from './support/highlight-analysis-world';

const CLIP_ID = 'clip-1';
const START_MS = 100_000;

/** `seconds` of 16 kHz mono noise, silent where the speaker pauses (times inside the clip). */
function spokenWav(seconds: number, gaps: readonly [number, number][]): Buffer {
  const pcm = Buffer.alloc(seconds * 32_000);
  for (let sample = 0; sample < seconds * 16_000; sample += 1) {
    const ms = sample / 16;
    const silent = gaps.some(([from, to]) => ms >= from && ms < to);
    pcm.writeInt16LE(silent ? 0 : ((sample * 7_919) % 16_000) - 8_000, sample * 2);
  }
  return pcmToWav(pcm, 16_000, 1);
}

const wavSeconds = (wav: Buffer): number => (wav.length - 44) / 32_000;
const GAPS: [number, number][] = [
  [8_000, 8_600],
  [17_000, 17_500],
  [25_000, 25_600],
];

const heard = (text: string, extra: Record<string, unknown> = {}) => ({
  kind: HighlightTranscriptionOutcomeKind.OK,
  reply: {
    text,
    language: 'ar',
    provider: 'GEMINI',
    model: 'clip-speech',
    durationSeconds: 9,
    costMicroUsd: 100,
    costKnown: true,
    noSpeech: false,
    ...extra,
  },
});
const transient = (failedAttempts: unknown[] = []) => ({
  kind: HighlightTranscriptionOutcomeKind.TRANSIENT,
  ...(failedAttempts.length === 0 ? {} : { failedAttempts }),
});
const attempt = () => ({
  provider: 'GEMINI',
  model: 'clip-speech',
  durationSeconds: 9,
  costMicroUsd: 41,
  costKnown: true,
  inputTokens: 278,
  outputTokens: 5,
});

function setup(clipSeconds = 30) {
  const world = new AnalysisWorld();
  const ports = new HighlightAnalysisPortsService(
    world.tool as never,
    world.workspace as never,
    world.charge as never,
    world.models as never,
  );
  const manager = new HighlightClipSpeechManager(
    ports,
    new HighlightAssetManager(ports),
    world.files,
    world.transcription as never,
    new HighlightAnalysisRepository(world.db.client),
  );
  const wav = spokenWav(clipSeconds, GAPS);
  world.tool.extractAudio.mockImplementation(async (request: { outputPath: string }) => {
    world.files.stored.set(request.outputPath, wav);
  });
  const request = (
    overrides: Partial<HighlightClipSpeechRequest> = {},
  ): HighlightClipSpeechRequest => ({
    jobId: JOB_ID,
    userId: 'user-1',
    clipId: CLIP_ID,
    startMs: START_MS,
    endMs: START_MS + clipSeconds * 1_000,
    languageHint: 'ar',
    title: 'A match',
    terms: ['Victory Royale'],
    policy: {} as never,
    generation: 7,
    signal: new AbortController().signal,
    ...overrides,
  });
  const costs = () => world.db.rows('highlightProviderCost');
  const sent = () => world.transcription.transcribe.mock.calls;
  return { world, manager, request, costs, sent };
}

describe('a clip heard again by the worker', () => {
  it('cuts the clip range of the source through the media tool, never a path of its own', async () => {
    const { world, manager, request } = setup();
    world.transcription.transcribe.mockImplementation(async (_wav: Buffer, id: string) =>
      heard(`Words of ${id.split(':').at(-1) ?? ''}.`),
    );

    await manager.hearClip(request());

    expect(world.tool.extractAudio).toHaveBeenCalledTimes(1);
    expect(world.tool.extractAudio.mock.calls[0]?.[0]).toMatchObject({
      startMs: START_MS,
      endMs: START_MS + 30_000,
      generation: 7,
    });
    // The clip's own file is removed again.
    expect(world.files.stored.size).toBe(0);
  });

  it('sends pieces of at most 12 s cut at the pauses, and answers them in source milliseconds', async () => {
    const { world, manager, request, sent } = setup();
    world.transcription.transcribe.mockImplementation(async (_wav: Buffer, id: string) =>
      heard(`Words of ${id.split(':').at(-1) ?? ''}.`),
    );

    const pieces = await manager.hearClip(request());

    const seconds = sent().map((call) => wavSeconds(call[0] as Buffer));
    expect(seconds.length).toBeGreaterThan(2);
    expect(Math.max(...seconds)).toBeLessThanOrEqual(12);
    expect(sent().map((call) => call[1])).toEqual(
      seconds.map((_s, index) => `hl:${JOB_ID}:clip:${CLIP_ID}:${String(index)}`),
    );
    expect(pieces).toHaveLength(seconds.length);
    expect(pieces?.[0]).toMatchObject({ startMs: START_MS, language: 'ar', text: 'Words of 0.' });
    expect(pieces?.at(-1)?.endMs).toBe(START_MS + 30_000);
    // A pause between 5 s and 12 s decides the first cut: the piece ends in one.
    expect(pieces?.[0]?.endMs).toBeGreaterThan(START_MS + 8_000);
    expect(pieces?.[0]?.endMs).toBeLessThan(START_MS + 8_700);
  });

  it('sends no prompt, model, term or language: only the audio, the id and the signal', async () => {
    const { world, manager, request, sent } = setup();
    world.transcription.transcribe.mockResolvedValue(heard('Words.'));
    const signal = new AbortController().signal;

    await manager.hearClip(request({ signal }));

    for (const call of sent()) {
      expect(call[2]).toBe(signal);
      // wav, request id, signal, and the late-reply callback. A fifth argument would be hints.
      expect(call).toHaveLength(4);
      expect(typeof call[3]).toBe('function');
    }
  });

  it('hears two pieces at once, no more', async () => {
    const { world, manager, request } = setup();
    let active = 0;
    let most = 0;
    world.transcription.transcribe.mockImplementation(async () => {
      active += 1;
      most = Math.max(most, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return heard('Words.');
    });

    await manager.hearClip(request());

    expect(most).toBe(2);
  });

  it('books each piece once when its reply arrives, naming the clip and the piece', async () => {
    const { world, manager, request, costs, sent } = setup();
    world.transcription.transcribe.mockResolvedValue(heard('Words.'));

    await manager.hearClip(request());

    const rows = costs();
    expect(rows).toHaveLength(sent().length);
    const keys = rows.map((row) => String(row['idempotencyKey']));
    for (const [index, key] of keys.entries()) {
      expect(key.startsWith(`hl-stt:${JOB_ID}:clip:${CLIP_ID}:${String(index)}:`)).toBe(true);
    }
    expect(new Set(keys).size).toBe(keys.length);
    expect(rows.every((row) => row['succeeded'] === true && row['stage'] === 'TRANSCRIBE')).toBe(
      true,
    );
    expect(rows.every((row) => row['freeJob'] === false)).toBe(true);
  });

  it('books a failed call as hl-stt-failed, even when the clip is not heard', async () => {
    const { world, manager, request, costs } = setup();
    world.transcription.transcribe.mockResolvedValue(transient([attempt()]));

    await expect(manager.hearClip(request())).resolves.toBeNull();

    const rows = costs();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row['succeeded']).toBe(false);
      expect(String(row['idempotencyKey'])).toContain(`hl-stt-failed:${JOB_ID}:clip:${CLIP_ID}:`);
      expect(String(row['idempotencyKey']).startsWith('hl-stt-failed:')).toBe(true);
    }
  });

  it('never marks a TRANSCRIBE piece blocked, whatever number the clip piece has', async () => {
    const { world, manager, request, costs } = setup();
    world.transcription.transcribe.mockResolvedValue({
      kind: HighlightTranscriptionOutcomeKind.BLOCKED,
      failedAttempts: [attempt()],
    });

    await expect(manager.hearClip(request())).resolves.toBeNull();

    expect(costs().length).toBeGreaterThan(0);
    expect(costs().some((row) => String(row['idempotencyKey']).startsWith('hl-stt-blocked'))).toBe(
      false,
    );
  });

  it('answers null at the first piece that is not heard and sends no later one', async () => {
    const { world, manager, request, sent } = setup();
    world.transcription.transcribe.mockImplementation(async (_wav: Buffer, id: string) =>
      id.endsWith(':0') ? transient() : heard('Words.'),
    );

    await expect(manager.hearClip(request())).resolves.toBeNull();

    // Piece 0 asked twice (a busy answer is asked once more) beside piece 1, which started with it.
    expect(sent().filter((call) => String(call[1]).endsWith(':0'))).toHaveLength(2);
    expect(sent().some((call) => String(call[1]).endsWith(':2'))).toBe(false);
  });

  it('answers null on a refusal, an unreadable source and a range no clip has', async () => {
    const { world, manager, request, sent } = setup();
    world.transcription.transcribe.mockResolvedValue({
      kind: HighlightTranscriptionOutcomeKind.PROVIDER_REFUSED,
    });
    await expect(manager.hearClip(request())).resolves.toBeNull();

    world.transcription.transcribe.mockClear();
    world.gone.add(`work/${JOB_ID}/source.mkv`);
    await expect(manager.hearClip(request())).resolves.toBeNull();
    expect(sent()).toHaveLength(0);

    const other = setup();
    for (const range of [
      { startMs: 5_000, endMs: 5_000 },
      { startMs: 0, endMs: 181_000 },
      { startMs: -1, endMs: 3_000 },
    ]) {
      await expect(other.manager.hearClip(other.request(range))).resolves.toBeNull();
    }
    expect(other.world.tool.extractAudio).not.toHaveBeenCalled();
  });

  it('answers null when the clip audio cannot be cut into pieces', async () => {
    const { world, manager, request } = setup();
    world.tool.extractAudio.mockImplementation(async (r: { outputPath: string }) => {
      world.files.stored.set(r.outputPath, Buffer.from('not a wav at all'));
    });
    await expect(manager.hearClip(request())).resolves.toBeNull();
    expect(world.transcription.transcribe).not.toHaveBeenCalled();
  });

  it('does not cut a request already sent when the clip is aborted: the late reply is booked once', async () => {
    const { world, manager, request, costs } = setup();
    const controller = new AbortController();
    const late = heard('Words said after the abort.');
    world.transcription.transcribe.mockImplementation(
      async (
        _wav: Buffer,
        _id: string,
        signal: AbortSignal,
        onLate: (outcome: unknown) => void,
      ) => {
        // The client stops waiting at the abort, but the request goes on and its answer arrives.
        controller.abort();
        expect(signal.aborted).toBe(true);
        setTimeout(() => onLate(late), 5);
        return transient();
      },
    );

    await expect(manager.hearClip(request({ signal: controller.signal }))).rejects.toBeDefined();

    await vi.waitFor(() => expect(costs().length).toBeGreaterThan(0));
    // Only the sent requests are booked, each once, nothing is sent after the abort.
    expect(costs()).toHaveLength(world.transcription.transcribe.mock.calls.length);
    expect(costs().every((row) => row['succeeded'] === true)).toBe(true);
  });

  it('lets a lost lease through so the unit stops, and anything else becomes null', async () => {
    const { world, manager, request } = setup();
    world.transcription.transcribe.mockRejectedValue(new HighlightLeaseLostError());
    await expect(manager.hearClip(request())).rejects.toBeInstanceOf(HighlightLeaseLostError);

    world.transcription.transcribe.mockRejectedValue(new Error('boom'));
    await expect(manager.hearClip(request())).resolves.toBeNull();
  });

  it('takes the repeated words out where two pieces share their edge, and drops empty pieces', async () => {
    const { world, manager, request } = setup();
    const texts = ['one two three four', 'three four five six', 'seven'];
    world.transcription.transcribe.mockImplementation(async (_wav: Buffer, id: string) => {
      const index = Number(id.split(':').at(-1));
      return index < 3 ? heard(texts[index] ?? '', { noSpeech: index === 2 }) : heard('');
    });

    const pieces = await manager.hearClip(request());

    expect(pieces?.map((piece) => piece.text).filter((text) => text.startsWith('one'))).toEqual([
      'one two three four',
    ]);
    expect(pieces?.every((piece) => piece.text !== '')).toBe(true);
  });
});
