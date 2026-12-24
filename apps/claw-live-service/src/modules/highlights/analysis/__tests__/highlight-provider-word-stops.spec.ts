// The word times a speech vendor returns: what they turn into, and that a vendor without them, a
// list that does not fit and the admin's switch each leave the unit on the old path.
import { HighlightStage } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pcmToWav } from '../../../processing/utilities/wav.utility';
import type { TranscribeWord } from '../../../processing/types/processing.types';
import { transcribeReplySchema } from '../../../processing/schemas/processing.schemas';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import type { HighlightTranscribedPiece } from '../types/highlight-analysis.types';
import {
  highlightProviderWordStops,
  highlightProviderWordTimes,
  withProviderWordStops,
} from '../utilities/highlight-provider-word-stops.utility';
import { AnalysisWorld, stageContext, workUnit } from './support/highlight-analysis-world';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({}) },
}));

const WORDS: TranscribeWord[] = [
  { startMs: 100, endMs: 400, text: 'We' },
  { startMs: 500, endMs: 900, text: 'tried' },
  { startMs: 1_000, endMs: 2_000, text: 'it' },
  { startMs: 2_600, endMs: 3_000, text: 'Then' },
  { startMs: 3_100, endMs: 3_300, text: 'we' },
  { startMs: 3_400, endMs: 4_000, text: 'stopped' },
];

function piece(over: Partial<HighlightTranscribedPiece> = {}): HighlightTranscribedPiece {
  return {
    seq: 10_010,
    startMs: 20_000,
    endMs: 30_000,
    text: 'We tried it. Then we stopped',
    language: 'en',
    isLyric: false,
    pauses: [],
    cost: { key: 'k', provider: 'p', model: null, costMicroUsd: null, seconds: 10, latencyMs: 1 },
    ...over,
  };
}

describe('the vendor word times of a piece', () => {
  it('finds each word of the text in the vendor list, ignoring case and punctuation', () => {
    const tokens = ['We', 'tried', 'it.', 'Then', 'we', 'stopped'];
    expect(highlightProviderWordTimes(tokens, WORDS)).toEqual(
      WORDS.map(({ startMs, endMs }) => ({ startMs, endMs })),
    );
    const punctuated = WORDS.map((word) => ({ ...word, text: `${word.text.toUpperCase()},` }));
    expect(highlightProviderWordTimes(tokens, punctuated)).not.toBeNull();
  });

  it('puts the full stop between the word before it and the word after it', () => {
    expect(highlightProviderWordStops(piece(), WORDS)).toEqual([
      { tail: 3, stopMs: 22_000, goMs: 22_600 },
    ]);
  });

  it('survives a word the vendor split or dropped, and gives that one no time', () => {
    const dropped = WORDS.filter((word) => word.text !== 'tried');
    const times = highlightProviderWordTimes(
      ['We', 'tried', 'it.', 'Then', 'we', 'stopped'],
      dropped,
    );
    expect(times?.at(1)).toBeNull();
    expect(times?.at(2)).toEqual({ startMs: 1_000, endMs: 2_000 });
  });

  it('trusts nothing when most words do not match (a different reading of the audio)', () => {
    const other: TranscribeWord[] = WORDS.map((word) => ({ ...word, text: 'zzz' }));
    expect(highlightProviderWordTimes(['We', 'tried', 'it.', 'Then', 'we'], other)).toBeNull();
    expect(highlightProviderWordStops(piece(), other)).toEqual([]);
  });

  it('gives no stop for a text with no full stop, or no words', () => {
    expect(
      highlightProviderWordStops(piece({ text: 'We tried it then we stopped' }), WORDS),
    ).toEqual([]);
    expect(highlightProviderWordStops(piece({ text: '' }), WORDS)).toEqual([]);
    expect(highlightProviderWordStops(piece(), [])).toEqual([]);
  });

  it('leaves a piece with no vendor words as the same object', () => {
    const heard = piece();
    expect(withProviderWordStops([heard], new Map())[0]).toBe(heard);
    expect(
      withProviderWordStops([heard], new Map([[heard.seq, WORDS]]))[0]?.wordStops,
    ).toHaveLength(1);
  });

  it('reads the reply with words, and drops only the words when they are malformed', () => {
    const base = {
      text: 'hi',
      language: 'en',
      provider: 'GROQ',
      model: 'whisper-large-v3-turbo',
      durationSeconds: 3,
      costMicroUsd: 1,
      costKnown: true,
      noSpeech: false,
    };
    expect(
      transcribeReplySchema.parse({ ...base, words: [{ startMs: 0, endMs: 5, text: 'hi' }] }).words,
    ).toHaveLength(1);
    const broken = transcribeReplySchema.parse({ ...base, words: [{ startMs: 'x' }] });
    expect(broken.text).toBe('hi');
    expect(broken.words).toBeUndefined();
    expect(transcribeReplySchema.parse(base).words).toBeUndefined();
  });
});

describe('TRANSCRIBE with vendor word times', () => {
  const chunk = { seq: 1, startMs: 27_500, endMs: 37_500 };
  const unit = workUnit(HighlightStage.TRANSCRIBE, 'chunk:1', chunk);
  let world: AnalysisWorld;

  const reply = (words?: TranscribeWord[]) => ({
    kind: HighlightTranscriptionOutcomeKind.OK,
    reply: {
      text: 'We tried it. Then we stopped',
      language: 'english',
      provider: 'GROQ',
      model: 'whisper-large-v3-turbo',
      durationSeconds: 10,
      costMicroUsd: 120,
      costKnown: true,
      noSpeech: false,
      ...(words === undefined ? {} : { words }),
    },
  });
  const noisyWav = (): Buffer => {
    const pcm = Buffer.alloc(10 * 32_000);
    for (let sample = 0; sample < 10 * 16_000; sample += 1) {
      pcm.writeInt16LE(((sample * 7_919) % 16_000) - 8_000, sample * 2);
    }
    return pcmToWav(pcm, 16_000, 1);
  };
  const run = async (policy?: Record<string, unknown>) => {
    world.tool.extractAudio.mockImplementationOnce(async (request: { outputPath: string }) => {
      world.files.stored.set(request.outputPath, noisyWav());
    });
    const ctx = { ...stageContext(), ...(policy === undefined ? {} : { policy }) };
    const outcome = await world.transcribe.run(ctx as never, unit, new AbortController().signal);
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    return (outcome as unknown as { result: { pieces: HighlightTranscribedPiece[] } }).result
      .pieces;
  };

  beforeEach(() => {
    world = new AnalysisWorld();
  });

  it('stores the full stop the vendor timed, and never asks the CPU aligner', async () => {
    world.transcription.transcribe.mockResolvedValue(reply(WORDS));
    const pieces = await run();
    expect(pieces).toHaveLength(1);
    expect(pieces[0]?.wordStops).toEqual([
      { tail: 3, stopMs: 27_500 + 2_000, goMs: 27_500 + 2_600 },
    ]);
    expect(world.aligner.align).not.toHaveBeenCalled();
  });

  it('with no word times from the vendor, takes the old path: the aligner is asked', async () => {
    world.transcription.transcribe.mockResolvedValue(reply());
    const pieces = await run();
    expect(pieces[0]?.wordStops).toBeUndefined();
    expect(world.aligner.align).toHaveBeenCalledTimes(1);
  });

  it('with the admin switch off, the vendor times are not used either', async () => {
    world.transcription.transcribe.mockResolvedValue(reply(WORDS));
    const pieces = await run({ platformDailyBudgetMicroUsd: 1_000_000, wordTimingEnabled: false });
    expect(pieces[0]?.wordStops).toBeUndefined();
    expect(world.aligner.align).not.toHaveBeenCalled();
  });

  it('words that do not fit the text leave the piece to the aligner', async () => {
    world.transcription.transcribe.mockResolvedValue(
      reply(WORDS.map((word) => ({ ...word, text: 'zzz' }))),
    );
    const pieces = await run();
    expect(pieces[0]?.wordStops).toBeUndefined();
    expect(world.aligner.align).toHaveBeenCalledTimes(1);
  });
});

describe('the share of words a vendor list must match', () => {
  const words = [
    { startMs: 0, endMs: 100, text: 'one' },
    { startMs: 100, endMs: 200, text: 'two' },
    { startMs: 200, endMs: 300, text: 'three' },
  ];
  const tokens = ['one', 'two', 'three', 'four'];

  it('is 80 percent unless the policy says otherwise', () => {
    expect(highlightProviderWordTimes(tokens, words)).toBeNull();
    expect(highlightProviderWordTimes(tokens, words, 75)).toHaveLength(4);
    expect(highlightProviderWordTimes(tokens, words, 76)).toBeNull();
  });
});
