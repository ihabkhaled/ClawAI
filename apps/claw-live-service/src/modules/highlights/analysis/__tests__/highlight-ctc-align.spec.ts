// Forced alignment of the product's own words to its own audio (ADR-247). The CTC model gives one
// score per letter per 20 ms frame; code finds the best monotonic path through the known letters.
import {
  HIGHLIGHT_CTC_BLANK_ID,
  HIGHLIGHT_CTC_VOCABULARY,
  HIGHLIGHT_CTC_VOCABULARY_SIZE,
} from '../constants/highlight-word-timing.constants';
import { alignHighlightCtc, highlightCtcLabels } from '../utilities/highlight-ctc-align.utility';

/** Scores where each listed frame strongly hears one letter and every other frame hears nothing. */
function logits(frames: number, heard: Readonly<Record<number, string>>): Float32Array {
  const scores = new Float32Array(frames * HIGHLIGHT_CTC_VOCABULARY_SIZE).fill(-8);
  const spoken = new Map(Object.entries(heard).map(([frame, letter]) => [Number(frame), letter]));
  for (let frame = 0; frame < frames; frame += 1) {
    const letter = spoken.get(frame);
    const id = letter === undefined ? HIGHLIGHT_CTC_BLANK_ID : HIGHLIGHT_CTC_VOCABULARY.get(letter);
    scores.set([0], frame * HIGHLIGHT_CTC_VOCABULARY_SIZE + (id ?? 0));
  }
  return scores;
}

describe('highlight CTC labels', () => {
  it('spells each word in the model alphabet, with a word mark between words', () => {
    const labels = highlightCtcLabels(['Café,', "it's."]);

    expect(labels.map((label) => label.token)).toEqual([0, 0, 0, 0, null, 1, 1, 1, 1]);
    expect(labels.at(0)?.id).toBe(HIGHLIGHT_CTC_VOCABULARY.get('C'));
    expect(labels.at(3)?.id).toBe(HIGHLIGHT_CTC_VOCABULARY.get('E'));
    expect(labels.at(4)?.id).toBe(HIGHLIGHT_CTC_VOCABULARY.get('|'));
  });

  it('gives a number it cannot spell one wildcard, and a lone dash nothing', () => {
    const labels = highlightCtcLabels(['1995', '—', 'ok']);

    expect(labels.map((label) => label.token)).toEqual([0, null, 2, 2]);
    expect(labels.at(0)?.id).toBeNull();
  });
});

describe('highlight CTC alignment', () => {
  it('times each word from its first letter to its last, in 20 ms frames', () => {
    const times = alignHighlightCtc(logits(40, { 3: 'H', 5: 'I', 9: '|', 20: 'N', 22: 'O' }), 40, [
      'Hi.',
      'No',
    ]);

    expect(times).toEqual([
      { startMs: 60, endMs: 120 },
      { startMs: 400, endMs: 460 },
    ]);
  });

  it('keeps a doubled letter apart', () => {
    const times = alignHighlightCtc(logits(20, { 2: 'O', 6: 'O' }), 20, ['oo']);

    expect(times).toEqual([{ startMs: 40, endMs: 140 }]);
  });

  it('has no time for a token with no letter or digit', () => {
    const times = alignHighlightCtc(logits(20, { 2: 'A', 8: 'B' }), 20, ['a', '—', 'b']);

    expect(times?.at(1)).toBeNull();
    expect(times?.at(2)?.startMs).toBe(160);
  });

  it('gives up when the audio is too short for the words', () => {
    expect(alignHighlightCtc(logits(3, {}), 3, ['reasonable'])).toBeNull();
  });

  it('gives up when there is nothing to spell or the scores do not fit the frames', () => {
    expect(alignHighlightCtc(logits(10, {}), 10, ['—'])).toBeNull();
    expect(alignHighlightCtc(logits(10, {}), 11, ['a'])).toBeNull();
  });
});
