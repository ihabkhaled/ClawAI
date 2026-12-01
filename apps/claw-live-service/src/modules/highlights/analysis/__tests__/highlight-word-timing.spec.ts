// Which pieces are aligned, what is stored, and that every failure leaves the unit as it was.
import { HighlightStage } from '@claw/shared-types';

import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { highlightSentenceLines } from '../../contracts/utilities/highlight-sentence.utility';
import type { UnitOutcome } from '../../contracts/types/highlight-stage.types';
import { HighlightAlignerProcessAdapter } from '../adapters/highlight-aligner-process.adapter';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import { HighlightWordTimingManager } from '../managers/highlight-word-timing.manager';
import { highlightTranscribeUnitResultSchema } from '../schemas/highlight-analysis-unit.schema';
import { HighlightWordAlignerService } from '../services/highlight-word-aligner.service';
import type {
  HighlightSpeechPiece,
  HighlightTranscribedPiece,
} from '../types/highlight-analysis.types';
import { AnalysisWorld, JOB_ID, stageContext, workUnit } from './support/highlight-analysis-world';
import {
  highlightAlignSamples,
  highlightWordStopsOf,
  needsHighlightWordTimes,
} from '../utilities/highlight-word-timing.utility';

/** The part of a policy version this code reads. */
const loadTestPolicy = (over: { wordTimingEnabled?: boolean } = {}) => over as never;

const highlightTestWav = (ms: number, sampleRate = 16_000): Buffer =>
  pcmToWav(Buffer.alloc(Math.floor((ms * sampleRate) / 1_000) * 2), sampleRate, 1);

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({}) },
}));

function piece(over: Partial<HighlightTranscribedPiece> = {}): HighlightTranscribedPiece {
  return {
    seq: 10_000,
    startMs: 20_000,
    endMs: 30_000,
    text: 'We tried it. Then we stopped',
    language: 'en',
    isLyric: false,
    pauses: [],
    cost: {
      key: 'k',
      provider: 'p',
      model: null,
      costMicroUsd: null,
      seconds: 10,
      latencyMs: 1,
    },
    ...over,
  };
}

function speech(source: HighlightTranscribedPiece): HighlightSpeechPiece {
  return {
    seq: source.seq,
    startMs: source.startMs,
    endMs: source.endMs,
    wav: highlightTestWav(source.endMs - source.startMs),
    pauses: [],
  };
}

const TIMES = [
  { startMs: 100, endMs: 400 },
  { startMs: 500, endMs: 900 },
  { startMs: 1_000, endMs: 2_000 },
  { startMs: 2_600, endMs: 3_000 },
  { startMs: 3_100, endMs: 3_300 },
  { startMs: 3_400, endMs: 4_000 },
];

function build(times: typeof TIMES | null = TIMES) {
  const aligner = new HighlightWordAlignerService(new HighlightAlignerProcessAdapter());
  const align = vi.spyOn(aligner, 'align').mockResolvedValue(times);
  return { manager: new HighlightWordTimingManager(aligner), align };
}

const done = (...pieces: HighlightTranscribedPiece[]): UnitOutcome => ({
  kind: HighlightUnitOutcomeKind.DONE,
  result: { pieces },
});

const storedPieces = (outcome: UnitOutcome): HighlightTranscribedPiece[] =>
  outcome.kind === HighlightUnitOutcomeKind.DONE
    ? highlightTranscribeUnitResultSchema.parse(outcome.result).pieces
    : [];

const never = new AbortController().signal;

describe('which pieces are aligned', () => {
  it('wants an English piece with a full stop between two words', () => {
    expect(needsHighlightWordTimes(piece())).toBe(true);
  });

  it.each([
    ['another language', { language: 'ar' }],
    ['no known language', { language: null }],
    ['letters that are not Latin, whatever the label says', { text: 'مرحبا بكم. اليوم نتحدث' }],
    ['a full stop only at the end', { text: 'we tried it and then we stopped.' }],
    ['no full stop', { text: 'we tried it then we stopped' }],
    ['nothing said', { text: '' }],
    ['more audio than a chunk holds', { endMs: 80_000 }],
  ])('skips %s', (_name, over) => {
    expect(needsHighlightWordTimes(piece(over))).toBe(false);
  });

  it('reads 16 kHz mono samples and nothing else', () => {
    expect(highlightAlignSamples(highlightTestWav(1_000))).toHaveLength(16_000);
    expect(highlightAlignSamples(highlightTestWav(1_000, 8_000))).toBeNull();
    expect(highlightAlignSamples(Buffer.from('not a wav'))).toBeNull();
  });
});

describe('where the stops fall', () => {
  const tokens = ['We', 'tried', 'it.', 'Then', 'we', 'stopped'];

  it('runs from the word before the stop to the word after it, in source time', () => {
    expect(highlightWordStopsOf(piece(), tokens, TIMES)).toEqual([
      { tail: 3, stopMs: 22_000, goMs: 22_600 },
    ]);
  });

  it('keeps no stop whose words have no time or that leaves a sliver', () => {
    const missing = TIMES.map((time, index) => (index === 3 ? null : time));
    const early = TIMES.map((time, index) => (index === 2 ? { startMs: 0, endMs: 150 } : time));

    expect(highlightWordStopsOf(piece(), tokens, missing)).toEqual([]);
    expect(highlightWordStopsOf(piece(), tokens, early)).toEqual([]);
  });
});

describe('HighlightWordTimingManager', () => {
  it('stores the stops of an aligned piece in the unit result', async () => {
    const heard = piece();
    const { manager, align } = build();

    const outcome = await manager.timed(
      loadTestPolicy(),
      'job-1',
      [speech(heard)],
      done(heard),
      never,
    );

    expect(storedPieces(outcome).at(0)?.wordStops).toEqual([
      { tail: 3, stopMs: 22_000, goMs: 22_600 },
    ]);
    expect(align.mock.calls.at(0)?.[1]).toEqual(['We', 'tried', 'it.', 'Then', 'we', 'stopped']);
  });

  it('does nothing when the admin switched it off', async () => {
    const heard = piece();
    const { manager, align } = build();
    const before = done(heard);

    const outcome = await manager.timed(
      loadTestPolicy({ wordTimingEnabled: false }),
      'job-1',
      [speech(heard)],
      before,
      never,
    );

    expect(outcome).toBe(before);
    expect(align).not.toHaveBeenCalled();
  });

  it('leaves a unit that is not done alone', async () => {
    const { manager, align } = build();
    const retry: UnitOutcome = {
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: 'HIGHLIGHT_TRANSCRIPTION_FAILED' as never,
    };

    await expect(manager.timed(loadTestPolicy(), 'job-1', [], retry, never)).resolves.toBe(retry);
    expect(align).not.toHaveBeenCalled();
  });

  it('keeps the transcript when the aligner gives nothing or breaks', async () => {
    const heard = piece();
    const nothing = build(null);
    const broken = build();
    broken.align.mockRejectedValue(new Error('boom'));

    for (const { manager } of [nothing, broken]) {
      const outcome = await manager.timed(
        loadTestPolicy(),
        'job-1',
        [speech(heard)],
        done(heard),
        never,
      );
      expect(storedPieces(outcome)).toEqual([heard]);
    }
  });

  it('asks nothing for a piece that would gain nothing', async () => {
    const heard = piece({ language: 'de' });
    const { manager, align } = build();

    const outcome = await manager.timed(
      loadTestPolicy(),
      'job-1',
      [speech(heard)],
      done(heard),
      never,
    );

    expect(storedPieces(outcome)).toEqual([heard]);
    expect(align).not.toHaveBeenCalled();
  });
});

describe('TRANSCRIBE with word timing', () => {
  it('stores the stops with the row the unit commits, and the cut utilities read them', async () => {
    const world = new AnalysisWorld();
    world.tool.extractAudio.mockImplementationOnce(async (request: { outputPath: string }) => {
      world.files.stored.set(request.outputPath, highlightTestWav(10_000));
    });
    world.transcription.transcribe.mockResolvedValue({
      kind: HighlightTranscriptionOutcomeKind.OK,
      reply: {
        text: 'We tried it. Then we stopped',
        language: 'english',
        provider: 'PROVIDER',
        model: 'speech-model',
        durationSeconds: 10,
        costMicroUsd: 1,
        costKnown: true,
        noSpeech: false,
      },
    });
    world.aligner.align.mockResolvedValue(TIMES);
    const chunk = { seq: 0, startMs: 20_000, endMs: 30_000 };
    const context = stageContext();

    const outcome = await world.transcribe.run(
      context,
      workUnit(HighlightStage.TRANSCRIBE, 'chunk:0', chunk),
      never,
    );
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) throw new Error('not done');
    await world.transcribe.persist(world.db.client, JOB_ID, outcome.result);

    const rows = world.db.rows('highlightTranscriptSegment') as unknown as {
      startMs: number;
      endMs: number;
      text: string;
      wordStops: unknown;
    }[];
    expect(rows.at(0)?.wordStops).toEqual([{ tail: 3, stopMs: 22_000, goMs: 22_600 }]);
    expect(highlightSentenceLines(rows).map((line) => [line.startMs, line.endMs])).toEqual([
      [20_000, 22_000],
      [22_600, 30_000],
    ]);
  });
});
