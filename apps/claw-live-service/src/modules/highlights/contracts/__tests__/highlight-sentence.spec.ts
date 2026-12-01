// Sentences from a transcript that has no word timing: a boundary counts only when punctuation and a
// measured pause agree. Checked on a real video against independent word timestamps.
import {
  highlightSentenceLines,
  highlightSpeechSpans,
} from '../utilities/highlight-sentence.utility';
import { KEPLER_CHUNK } from './support/highlight-live-show-chunks';
import {
  LIGHTNING_SEGMENTS,
  LIGHTNING_SENTENCE_GAPS,
} from './support/highlight-lightning-transcript';

// The independent word timestamps place a word's start early, inside the silence before it (checked
// on the audio level), so the late side of a gap gets more room.
const EARLY_MS = 450;
const LATE_MS = 700;

function inGap(ms: number, gap: readonly [number, number]): boolean {
  return ms >= gap[0] - EARLY_MS && ms <= gap[1] + LATE_MS;
}

describe('highlight sentences', () => {
  const spans = highlightSpeechSpans(highlightSentenceLines(LIGHTNING_SEGMENTS));

  it('ends and starts every clean span where a sentence really does', () => {
    expect(spans.length).toBeGreaterThan(9);
    for (const span of spans.slice(0, -1)) {
      const gap = LIGHTNING_SENTENCE_GAPS.find((item) => inGap(span.endMs, item));
      expect(gap, `span ending at ${String(span.endMs)} ms`).toBeDefined();
    }
    for (const span of spans.slice(1)) {
      const gap = LIGHTNING_SENTENCE_GAPS.find((item) => inGap(span.startMs, item));
      expect(gap, `span starting at ${String(span.startMs)} ms`).toBeDefined();
    }
  });

  it('finds most real sentence gaps', () => {
    const found = LIGHTNING_SENTENCE_GAPS.filter((gap) =>
      spans.some((span) => inGap(span.endMs, gap)),
    );
    expect(found.length).toBeGreaterThanOrEqual(11);
  });

  it('never trusts the full stop a chunk join adds when no pause was measured there', () => {
    // Two chunks cut mid-speech overlap by 1.5 s, and speech-to-text ends each with a full stop.
    const joined = highlightSpeechSpans(
      highlightSentenceLines([
        { startMs: 0, endMs: 29_000, text: 'It may prove useful to predict.', pauses: [] },
        {
          startMs: 27_500,
          endMs: 56_500,
          text: 'Weather outcomes. Then it ends.',
          pauses: [{ startMs: 44_000, endMs: 44_900 }],
        },
      ]),
    );
    expect(joined).toEqual([
      { startMs: 0, endMs: 44_000 },
      { startMs: 44_900, endMs: 56_500 },
    ]);
  });

  it('never calls an overlapping join clean: its words are cut mid-speech and heard twice', () => {
    // Real: the first chunk ended "ASIM is micro." and the next began "A is micro and together".
    const joined = highlightSpeechSpans(
      highlightSentenceLines([
        {
          startMs: 110_000,
          endMs: 139_000,
          text: 'So, LIS is macro, ASIM is micro.',
          pauses: [{ startMs: 138_700, endMs: 139_000 }],
        },
        {
          startMs: 137_500,
          endMs: 166_500,
          text: 'A is micro and together they combine.',
          pauses: [],
        },
      ]),
    );
    expect(joined.some((span) => Math.abs(span.endMs - 138_700) < 1_000)).toBe(false);
  });

  it('is unsure of a stop when a longer pause nearby is left without one', () => {
    // A slow list: the sentence ends after "elves", not at the comma pause that sits nearer the
    // expected second. Real pauses from the lightning video.
    const real = highlightSpeechSpans(highlightSentenceLines(LIGHTNING_SEGMENTS));
    expect(real.some((span) => Math.abs(span.endMs - 51_320) < 200)).toBe(false);
    const slow = highlightSpeechSpans(
      highlightSentenceLines([
        {
          startMs: 0,
          endMs: 10_000,
          text: 'One two three four. Five six.',
          pauses: [
            { startMs: 6_100, endMs: 6_400 },
            { startMs: 7_600, endMs: 8_500 },
          ],
        },
      ]),
    );
    expect(slow.map((span) => span.endMs)).not.toContain(6_100);
  });

  it('does not trust a pause where the first chunk stops without a full stop', () => {
    // "...a more scientific sounding" runs into the next chunk.
    expect(spans.some((span) => span.startMs < 54_000 && span.endMs > 57_000)).toBe(true);
  });

  it('times each sentence far closer than a share of its whole chunk', () => {
    const lines = highlightSentenceLines(LIGHTNING_SEGMENTS);
    const blue = lines.find((line) => line.text.startsWith('Blue jet'));
    // The independent timestamps put "Blue" at 48.04 s.
    expect(Math.abs((blue?.startMs ?? 0) - 48_040)).toBeLessThan(600);
    expect(blue?.text.endsWith('elves.')).toBe(true);
  });

  it('keeps every word of the transcript, in order', () => {
    const joined = highlightSentenceLines(LIGHTNING_SEGMENTS)
      .map((line) => line.text)
      .join(' ');
    expect(joined).toBe(LIGHTNING_SEGMENTS.map((segment) => segment.text).join(' '));
  });

  it('is one span, never clean inside, when no pause was measured', () => {
    const only = highlightSpeechSpans(
      highlightSentenceLines([
        { startMs: 0, endMs: 20_000, text: 'One thing. Another thing. A third.', pauses: [] },
      ]),
    );
    expect(only).toEqual([{ startMs: 0, endMs: 20_000 }]);
  });

  it('keeps the old chunk edges for a transcript stored before pauses were measured', () => {
    const stored = highlightSpeechSpans(
      highlightSentenceLines([
        { startMs: 0, endMs: 29_000, text: 'First chunk with a stop.', pauses: null },
        { startMs: 27_500, endMs: 56_500, text: 'goes on.', pauses: null },
        { startMs: 60_000, endMs: 80_000, text: 'After a silence.' },
      ]),
    );
    expect(stored).toEqual([
      { startMs: 0, endMs: 56_500 },
      { startMs: 60_000, endMs: 80_000 },
    ]);
  });

  it('cuts speech written without punctuation only at a long pause', () => {
    const words = Array.from({ length: 40 }, (_u, index) => `word${String(index)}`).join(' ');
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        {
          startMs: 0,
          endMs: 29_000,
          text: words,
          pauses: [
            { startMs: 9_000, endMs: 9_300 },
            { startMs: 14_000, endMs: 15_200 },
          ],
        },
      ]),
    );
    expect(found).toEqual([
      { startMs: 0, endMs: 14_000 },
      { startMs: 15_200, endMs: 29_000 },
    ]);
  });

  it.each([
    'هذه جملة أولى. وهذه جملة ثانية؟ وهذه جملة ثالثة.',
    '最初の文はここです。次の文はここです。三つ目の文です。',
  ])('reads the full stops of "%s"', (text) => {
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        {
          startMs: 0,
          endMs: 9_000,
          text,
          pauses: [
            { startMs: 2_800, endMs: 3_300 },
            { startMs: 5_900, endMs: 6_400 },
          ],
        },
      ]),
    );
    expect(found).toHaveLength(3);
  });

  it('never ends a sentence at a title or an initial, even before a pause', () => {
    // Real: "So I'd like to invite back Dr. [0.26 s] Aki and Dr. Nicole".
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        {
          startMs: 0,
          endMs: 9_000,
          text: 'Please welcome Dr. Aki and J. Smith. They study planets.',
          pauses: [
            { startMs: 1_900, endMs: 2_200 },
            { startMs: 3_900, endMs: 4_200 },
            { startMs: 6_000, endMs: 6_600 },
          ],
        },
      ]),
    );
    expect(found.map((span) => span.endMs)).toEqual([6_000, 9_000]);
  });

  it('never moves a full stop onto a hesitation inside the next sentence', () => {
    const found = highlightSpeechSpans(highlightSentenceLines([KEPLER_CHUNK]));
    expect(found.map((span) => span.endMs)).not.toContain(934_060);
  });

  it('never cuts at a gap shorter than a stop between sentences', () => {
    // Real: "about 500 and I [0.24 s] think that was close to one of your answers."
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        {
          startMs: 0,
          endMs: 10_000,
          text: 'One two three four. Five six seven eight.',
          pauses: [{ startMs: 4_800, endMs: 5_040 }],
        },
      ]),
    );
    expect(found).toEqual([{ startMs: 0, endMs: 10_000 }]);
  });

  // Real: "...that fit across the diameter. | and it would actually take 1.3 million". Speech-to-text
  // ends every piece with a full stop, and the next piece, starting in lowercase, says it went on.
  const pieces = (second: string, gapMs = 0) => [
    {
      startMs: 0,
      endMs: 9_000,
      text: 'About 109 earths fit across the diameter.',
      pauses: [{ startMs: 8_400, endMs: 9_000 }],
    },
    {
      startMs: 9_000 + gapMs,
      endMs: 18_000 + gapMs,
      text: second,
      pauses: [{ startMs: 9_000 + gapMs, endMs: 9_300 + gapMs }],
    },
  ];

  it.each([
    'and it would take many more.',
    '#asknasa or leave a comment.',
    '“and it would take many more.',
  ])('does not end a sentence at a piece the next one continues: "%s"', (text) => {
    expect(highlightSpeechSpans(highlightSentenceLines(pieces(text)))).toEqual([
      { startMs: 0, endMs: 18_000 },
    ]);
  });

  it.each([
    'And it would take many more.',
    '11 billion miles from us.',
    'ومن الممكن أن يستغرق وقتا.',
  ])('still ends it when the next piece does not say it went on: "%s"', (text) => {
    expect(highlightSpeechSpans(highlightSentenceLines(pieces(text)))).toHaveLength(2);
  });

  it('still ends it after a long silence, whatever the next piece says', () => {
    const apart = highlightSpeechSpans(
      highlightSentenceLines(pieces('and it would take many more.', 1_500)),
    );
    expect(apart).toHaveLength(2);
  });

  // Short pieces made this common: in a punctuated transcript a piece with no full stop at all
  // went on ("...dense clouds or even | possibly"), however long the speaker paused.
  const punctuated = (
    startMs: number,
    text: string,
    pauses: { startMs: number; endMs: number }[],
  ) => ({
    startMs,
    endMs: startMs + 10_000,
    text,
    pauses,
  });
  const said = punctuated(0, 'We looked for them. We found many.', [
    { startMs: 5_000, endMs: 5_600 },
    { startMs: 9_400, endMs: 10_000 },
  ]);

  it('never ends a sentence at a piece without a full stop, in a transcript that has them', () => {
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        said,
        punctuated(10_000, 'covered in oceans and dense clouds or even', [
          { startMs: 10_000, endMs: 10_600 },
          { startMs: 19_200, endMs: 20_000 },
        ]),
        punctuated(20_000, 'Possibly something else. The end.', [
          { startMs: 20_000, endMs: 20_700 },
        ]),
      ]),
    );
    expect(found.some((span) => Math.abs(span.endMs - 19_200) < 1_000)).toBe(false);
  });

  it('never splits such a piece at a hesitation inside it', () => {
    const lines = highlightSentenceLines([
      said,
      punctuated(
        10_000,
        'and we had painted these observing sectors on the southern part of the sky so that',
        [{ startMs: 14_000, endMs: 15_200 }],
      ),
    ]);
    expect(lines.filter((line) => line.startMs >= 10_000)).toHaveLength(1);
  });

  it('needs the same pause at a join as inside a piece before it ends a sentence there', () => {
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        punctuated(0, 'They will continue that journey.', [{ startMs: 9_880, endMs: 10_000 }]),
        punctuated(10_000, 'For billions of years.', [{ startMs: 10_000, endMs: 10_120 }]),
      ]),
    );
    expect(found).toEqual([{ startMs: 0, endMs: 20_000 }]);
  });

  it('keeps the other fields of a segment, like its language', () => {
    const [line] = highlightSentenceLines([
      { startMs: 0, endMs: 5_000, text: 'Hallo.', pauses: [], language: 'de' },
    ]);
    expect(line).toMatchObject({ language: 'de', text: 'Hallo.' });
    expect(line).not.toHaveProperty('pauses');
  });

  it('treats stored pauses it cannot read as none measured', () => {
    const found = highlightSpeechSpans(
      highlightSentenceLines([
        { startMs: 0, endMs: 5_000, text: 'One. Two.', pauses: { not: 'a list' } },
      ]),
    );
    expect(found).toEqual([{ startMs: 0, endMs: 5_000 }]);
  });

  it.each([
    ['full stops', 'a. '.repeat(700)],
    ['no spaces', '.'.repeat(2_000)],
    ['commas', ',a '.repeat(700)],
    ['quotes', '."'.repeat(1_000)],
    ['closing brackets', `.${')'.repeat(2_000)}`],
  ])('stays fast on a hostile transcript of %s', (_name, text) => {
    const segments = Array.from({ length: 800 }, (_u, index) => ({
      startMs: index * 29_000,
      endMs: (index + 1) * 29_000,
      text: text.slice(0, 2_000),
      pauses: Array.from({ length: 200 }, (_v, at) => ({
        startMs: index * 29_000 + at * 140,
        endMs: index * 29_000 + at * 140 + 100,
      })),
    }));
    const started = performance.now();
    highlightSpeechSpans(highlightSentenceLines(segments));
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
