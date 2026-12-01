// A transcript row whose full stops have exact times (forced alignment, ADR-247) is cut there, and a
// clip may be cut at that place. Anything that does not fit the row is ignored: today's rules apply.
import { highlightMeasuredPauses } from '../utilities/highlight-measured-pause.utility';
import {
  highlightSentenceLines,
  highlightSpeechSpans,
} from '../utilities/highlight-sentence.utility';
import { splitHighlightRowsAtWordStops } from '../utilities/highlight-word-stop.utility';

const ROW = {
  startMs: 10_000,
  endMs: 22_000,
  text: 'We built it last year. It works well now. And then we',
  pauses: [{ startMs: 15_100, endMs: 15_600 }],
  wordStops: [
    { tail: 7, stopMs: 15_100, goMs: 15_600 },
    { tail: 3, stopMs: 18_000, goMs: 18_400 },
  ],
};

describe('highlight word stops', () => {
  it('splits a row at its stops, and the cutter may cut there', () => {
    const parts = splitHighlightRowsAtWordStops([ROW]);

    expect(parts.map((part) => [part.startMs, part.endMs, part.text])).toEqual([
      [10_000, 15_100, 'We built it last year.'],
      [15_600, 18_000, 'It works well now.'],
      [18_400, 22_000, 'And then we'],
    ]);
    expect(parts.every((part) => !('wordStops' in part))).toBe(true);
  });

  it('keeps each part the pauses within 600 ms of it', () => {
    const parts = splitHighlightRowsAtWordStops([ROW]);

    expect(parts.map((part) => part.pauses)).toEqual([
      [{ startMs: 15_100, endMs: 15_600 }],
      [{ startMs: 15_100, endMs: 15_600 }],
      [],
    ]);
  });

  it('keeps pauses unmeasured on a row that had none measured', () => {
    const parts = splitHighlightRowsAtWordStops([{ ...ROW, pauses: null }]);

    expect(parts.map((part) => part.pauses)).toEqual([null, null, null]);
  });

  it('counts a stop from the end, so words trimmed off the front do not move it', () => {
    // The stitch removed the first two words the piece before had already said.
    const parts = splitHighlightRowsAtWordStops([
      { ...ROW, text: 'it last year. It works well now. And then we' },
    ]);

    expect(parts.map((part) => part.text)).toEqual([
      'it last year.',
      'It works well now.',
      'And then we',
    ]);
  });

  it.each([
    ['not a list', 'nonsense'],
    ['a stop that is not a full stop in the text', [{ tail: 5, stopMs: 15_100, goMs: 15_600 }]],
    ['a stop before the first word', [{ tail: 40, stopMs: 15_100, goMs: 15_600 }]],
    ['a stop outside the row', [{ tail: 7, stopMs: 30_000, goMs: 30_100 }]],
    ['a stop glued to the row start', [{ tail: 7, stopMs: 10_100, goMs: 10_200 }]],
    ['speech that goes on before it stops', [{ tail: 7, stopMs: 15_100, goMs: 15_000 }]],
  ])('leaves the row as it was for %s', (_name, wordStops) => {
    const row = { ...ROW, wordStops };

    expect(splitHighlightRowsAtWordStops([row])).toEqual([row]);
  });

  it('drops a stop that is out of time order and keeps the others', () => {
    const parts = splitHighlightRowsAtWordStops([
      {
        ...ROW,
        wordStops: [
          { tail: 7, stopMs: 18_000, goMs: 18_400 },
          { tail: 3, stopMs: 15_100, goMs: 15_600 },
        ],
      },
    ]);

    expect(parts).toHaveLength(2);
  });

  it('gives the sentence lines the exact times, and the measured pauses stay one list', () => {
    const lines = highlightSentenceLines([ROW]);

    expect(lines.map((line) => [line.startMs, line.endMs])).toEqual([
      [10_000, 15_100],
      [15_600, 18_000],
      [18_400, 22_000],
    ]);
    expect(highlightSpeechSpans(lines).at(0)).toEqual({ startMs: 10_000, endMs: 15_100 });
    expect(highlightMeasuredPauses([ROW])).toEqual([{ startMs: 15_100, endMs: 15_600 }]);
  });
});
