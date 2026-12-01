// A clip starts and ends between sentences, inside the user's length. When no such cut exists the
// candidate gives way to one that has it, and an outro or a request to subscribe is never a clip.
import { HighlightBoundaryQuality, HighlightCategory } from '@claw/shared-types';

import {
  LIGHTNING_SEGMENTS,
  LIGHTNING_SENTENCE_GAPS,
} from '../../contracts/__tests__/support/highlight-lightning-transcript';
import type { HighlightProposal, HighlightTimeline } from '../types/highlight-selection.types';
import {
  buildHighlightTimeline,
  cutHighlightClip,
  moveHighlightEdge,
} from '../utilities/highlight-boundary.utility';
import { mergeHighlightProposals } from '../utilities/highlight-candidate-merge.utility';

const lightning = buildHighlightTimeline({
  durationMs: 111_500,
  signals: [],
  speech: LIGHTNING_SEGMENTS,
});

function betweenSentences(ms: number): boolean {
  return (
    ms <= 1_440 ||
    ms >= 111_500 ||
    LIGHTNING_SENTENCE_GAPS.some(([from, to]) => ms >= from - 450 && ms <= to + 700)
  );
}

/** Sentences of five seconds with half a second between them. */
function sentences(count: number, extra: Record<number, string> = {}): HighlightTimeline {
  return buildHighlightTimeline({
    durationMs: count * 5_500,
    signals: [],
    speech: Array.from({ length: count }, (_u, index) => ({
      startMs: index * 5_500,
      endMs: index * 5_500 + 5_000,
      text: extra[index] ?? `This is sentence number ${String(index)}.`,
      pauses: [],
    })),
  });
}

/** True when `ms` is in one of the half-second gaps of `sentences()`. */
function inSentenceGap(ms: number): boolean {
  const into = ms % 5_500;
  return into >= 5_000 || into === 0;
}

function moment(payoffMs: number): { coreStartMs: number; coreEndMs: number; payoffMs: number } {
  return { coreStartMs: payoffMs - 2_000, coreEndMs: payoffMs + 3_000, payoffMs };
}

const LENGTH = { minMs: 20_000, maxMs: 60_000 };

describe('highlight sentence cuts', () => {
  it.each([3_000, 19_000, 46_000, 63_000, 90_000])(
    'cuts the real video between sentences around %i ms',
    (payoff) => {
      const cut = cutHighlightClip(lightning, { ...moment(payoff), ...LENGTH });
      expect(cut?.boundary).toBe(HighlightBoundaryQuality.SOFT);
      expect(cut?.midSpeech).toBe(false);
      expect(betweenSentences(cut?.startMs ?? -1), `start ${String(cut?.startMs)}`).toBe(true);
      expect(betweenSentences(cut?.endMs ?? -1), `end ${String(cut?.endMs)}`).toBe(true);
      const length = (cut?.endMs ?? 0) - (cut?.startMs ?? 0);
      expect(length).toBeGreaterThanOrEqual(20_000);
      expect(length).toBeLessThanOrEqual(60_000);
      expect(cut?.startMs).toBeLessThanOrEqual(payoff);
      expect(cut?.endMs).toBeGreaterThanOrEqual(payoff);
    },
  );

  // A cut on a pause under 450 ms was wrong about twice as often (32% against 9% on a real talk).
  it('takes a sentence gap with a longer pause over a nearer one with a short pause', () => {
    // Five second sentences with 320 ms gaps; one ends at 75.9 s, just before the aimed end.
    const line = (startMs: number, endMs: number) => ({
      startMs,
      endMs,
      text: 'This is a sentence.',
      pauses: [],
    });
    const speech = [
      ...Array.from({ length: 14 }, (_u, index) =>
        line(440 + index * 5_420, 5_440 + index * 5_420),
      ),
      line(76_220, 77_600),
      // A 700 ms pause after the sentence that ends at 77.6 s.
      ...Array.from({ length: 8 }, (_u, index) =>
        line(78_300 + index * 5_320, 83_300 + index * 5_320),
      ),
    ];
    const timeline = buildHighlightTimeline({ durationMs: 121_000, signals: [], speech });
    const cut = cutHighlightClip(timeline, { ...moment(60_000), ...LENGTH });
    expect(cut?.midSpeech).toBe(false);
    expect(cut?.endMs).toBe(77_900);
  });

  // No sentence ends for two minutes (real: fast talk speech-to-text never stopped). The cut still
  // falls in speech, but at a breath, never inside a word.
  it('cuts at measured pauses when no sentence ends inside the wanted length', () => {
    const speech = Array.from({ length: 32 }, (_u, index) => {
      const startMs = index * 10_000;
      return {
        startMs,
        endMs: startMs + 10_000,
        text: index < 24 ? 'and so on and on' : 'It ends here. And there.',
        pauses: [
          // A pause cut in two by two pieces of one chunk counts as one.
          { startMs, endMs: startMs + 200 },
          { startMs: startMs + 4_000, endMs: startMs + 4_100 },
          { startMs: startMs + 7_000, endMs: startMs + 7_600 },
          { startMs: startMs + 9_800, endMs: startMs + 10_000 },
        ],
      };
    });
    const timeline = buildHighlightTimeline({ durationMs: 320_000, signals: [], speech });
    const cut = cutHighlightClip(timeline, { ...moment(103_300), ...LENGTH });
    expect(cut).toMatchObject({ boundary: HighlightBoundaryQuality.HARD, midSpeech: true });
    const inPause = (ms: number): boolean => {
      const into = ms % 10_000;
      return (into >= 7_000 && into <= 7_600) || into >= 9_800 || into <= 200;
    };
    expect(inPause(cut?.startMs ?? 1), `start ${String(cut?.startMs)}`).toBe(true);
    expect(inPause(cut?.endMs ?? 1), `end ${String(cut?.endMs)}`).toBe(true);
    expect((cut?.endMs ?? 0) - (cut?.startMs ?? 0)).toBeGreaterThanOrEqual(20_000);
  });

  it('fills a short moment with whole sentences, not to exactly the shortest length', () => {
    const cut = cutHighlightClip(sentences(40), { ...moment(101_000), ...LENGTH });
    expect(cut?.midSpeech).toBe(false);
    expect(inSentenceGap(cut?.startMs ?? 1)).toBe(true);
    expect(inSentenceGap(cut?.endMs ?? 1)).toBe(true);
    expect((cut?.endMs ?? 0) - (cut?.startMs ?? 0)).toBeGreaterThan(20_000);
  });

  it.each([
    [15_000, 20_000],
    [17_000, 24_000],
    [58_000, 62_000],
  ])('never leaves the wanted length %i..%i ms', (minMs, maxMs) => {
    for (let payoff = 3_000; payoff < 210_000; payoff += 3_700) {
      const cut = cutHighlightClip(sentences(40), { ...moment(payoff), minMs, maxMs });
      const length = (cut?.endMs ?? 0) - (cut?.startMs ?? 0);
      expect(length, `payoff ${String(payoff)}`).toBeGreaterThanOrEqual(minMs);
      expect(length, `payoff ${String(payoff)}`).toBeLessThanOrEqual(maxMs);
      expect(cut?.startMs).toBeLessThanOrEqual(payoff);
      expect(cut?.endMs).toBeGreaterThanOrEqual(payoff);
    }
  });

  it('says the cut falls in speech when no sentence boundary fits the length', () => {
    const oneSentence = buildHighlightTimeline({
      durationMs: 600_000,
      signals: [],
      speech: [{ startMs: 0, endMs: 600_000, text: 'It never stops', pauses: [] }],
    });
    const cut = cutHighlightClip(oneSentence, { ...moment(105_000), ...LENGTH });
    expect(cut).toMatchObject({ boundary: 'HARD', midSpeech: true });
  });

  it.each([
    'For more science that sounds like fiction, stay tuned.',
    'For more on this story, visit science.nasa.gov.',
    'If you liked this, please subscribe to our channel.',
    'Thanks for watching!',
    'This video is sponsored by our partner.',
    'Visit science.nasa.gov for the latest.',
    'اشتركوا في القناة.',
    '¡Suscríbete a nuestro canal!',
  ])('never builds a clip on or over the outro "%s"', (line) => {
    const timeline = sentences(40, { 37: line });
    const outroStart = 37 * 5_500;
    // A moment seen on the end card, after the sign-off, is dropped.
    expect(cutHighlightClip(timeline, { ...moment(38 * 5_500 + 2_000), ...LENGTH })).toBeNull();
    // A moment just before it ends before the sign-off starts.
    const before = cutHighlightClip(timeline, { ...moment(35 * 5_500), ...LENGTH });
    expect(before?.endMs).toBeLessThanOrEqual(outroStart);
    expect(before?.midSpeech).toBe(false);
  });

  it('skips a sponsor read in the middle without dropping the rest of the video', () => {
    const timeline = sentences(60, { 20: 'This episode is brought to you by our sponsor.' });
    expect(cutHighlightClip(timeline, { ...moment(40 * 5_500 + 2_000), ...LENGTH })).not.toBeNull();
    const after = cutHighlightClip(timeline, { ...moment(22 * 5_500 + 2_000), ...LENGTH });
    expect(after?.startMs).toBeGreaterThanOrEqual(20 * 5_500 + 5_000);
  });

  it('ends a long show at its sign-off, trailer footage after it included', () => {
    // Real: a 31:46 show said "We'll see you next time." at 28:21; a trailer followed it.
    const timeline = buildHighlightTimeline({
      durationMs: 1_906_000,
      signals: [],
      speech: [
        { startMs: 1_699_000, endMs: 1_702_500, text: "We'll see you next time.", pauses: [] },
        { startMs: 1_860_000, endMs: 1_906_000, text: 'By any means necessary.', pauses: [] },
      ],
    });
    expect(cutHighlightClip(timeline, { ...moment(1_880_000), ...LENGTH })).toBeNull();
  });

  it('keeps ordinary speech that only sounds like a sign-off', () => {
    const timeline = sentences(40, {
      36: 'For more than twenty years the station has circled the planet.',
      37: 'Many scientists subscribe to this theory.',
    });
    expect(cutHighlightClip(timeline, { ...moment(37 * 5_500 + 1_000), ...LENGTH })).not.toBeNull();
  });

  it('moves a judge edge only to a place between sentences', () => {
    const timeline = sentences(40);
    const cut = {
      startMs: 10 * 5_500 - 150,
      endMs: 15 * 5_500 - 200,
      boundary: HighlightBoundaryQuality.SOFT,
      midSpeech: false,
    };
    const edge = { isStart: true, payoffMs: 70_000, ...LENGTH };
    const moved = moveHighlightEdge(timeline, cut, { ...edge, toMs: 11 * 5_500 + 400 });
    expect(moved?.startMs).toBe(11 * 5_500 - 150);
    expect(moveHighlightEdge(timeline, cut, { ...edge, toMs: 11 * 5_500 + 2_700 })).toBeNull();
  });
});

describe('the shortlist keeps clean cuts', () => {
  function proposal(index: number, score: number, midSpeech: boolean): HighlightProposal {
    const startMs = index * 90_000;
    return {
      startMs,
      endMs: startMs + 30_000,
      payoffMs: startMs + 15_000,
      score,
      category: HighlightCategory.FUNNY,
      reason: '',
      boundary: midSpeech ? HighlightBoundaryQuality.HARD : HighlightBoundaryQuality.SOFT,
      midSpeech,
      evidence: [],
    };
  }

  it('drops every cut in speech while any clean one exists, however it scores', () => {
    const merged = mergeHighlightProposals([[proposal(0, 99, true), proposal(1, 20, false)]], 5);
    expect(merged.map((item) => item.score)).toEqual([20]);
  });

  it('keeps them, marked HARD, when the video has no clean cut at all', () => {
    const merged = mergeHighlightProposals([[proposal(0, 99, true), proposal(1, 20, true)]], 5);
    expect(merged).toHaveLength(2);
  });
});
