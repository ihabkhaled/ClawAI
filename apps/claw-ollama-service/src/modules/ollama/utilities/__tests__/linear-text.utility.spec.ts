import { findOccurrences, firstAtOrAfter, lastAtOrBefore } from '../occurrence-index.utility';
import { hyphenateLetterNumberRuns } from '../letter-number-hyphen.utility';
import { findParameterSizeInTag } from '../parameter-tag.utility';

// Each linear helper is checked against the regular expression it replaced on many
// small generated inputs (small, so the old pattern stays fast), then timed on a
// hostile 200,000-character input that does not end with the closing character.
// "old" times are the pattern on the same input, measured 2026-11-29 on Node 24.

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function randomText(random: () => number, alphabet: readonly string[], maxLength: number): string {
  let text = '';
  for (let count = Math.floor(random() * (maxLength + 1)); count > 0; count -= 1) {
    text += alphabet[Math.floor(random() * alphabet.length)] ?? '';
  }
  return text;
}

function within500ms(run: () => unknown): void {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(500);
}

describe('findParameterSizeInTag', () => {
  it('matches tag.match(/(\\d+(?:\\.\\d+)?[bm])/i)?.[1] on 40,000 generated tags', () => {
    const random = seededRandom(21);
    const alphabet = [
      '0',
      '1',
      '7',
      '3',
      '.',
      '.',
      'b',
      'B',
      'm',
      'M',
      'x',
      '-',
      ' ',
      'e',
      'a',
      'é',
    ];
    for (let run = 0; run < 40_000; run += 1) {
      const tag = randomText(random, alphabet, 14);
      expect(findParameterSizeInTag(tag), tag).toBe(tag.match(/(\d+(?:\.\d+)?[bm])/i)?.[1] ?? null);
    }
  });

  it.each([
    ['7b', '7b'],
    ['1.5B', '1.5B'],
    ['qwen3-135m-instruct', '135m'],
    ['8x7b', '7b'],
    ['2.b', null],
    ['latest', null],
    ['', null],
    ['3.5x 70B', '70B'],
  ])('%j gives %j', (tag, expected) => {
    expect(findParameterSizeInTag(tag)).toBe(expected);
  });

  // The pattern took 1.0 s on 64,000 zeros and about 10 s on this input (old).
  it('reads 200,000 digits with no unit in under 500 ms', () => {
    within500ms(() => expect(findParameterSizeInTag('0'.repeat(200_000))).toBeNull());
  });

  it('reads 200,000 "1." pairs with no unit in under 500 ms', () => {
    within500ms(() => expect(findParameterSizeInTag('1.'.repeat(100_000))).toBeNull());
  });
});

describe('hyphenateLetterNumberRuns', () => {
  it('matches replaceAll(/([a-z]+)(\\d+(?:\\.\\d+)?)/g, "$1-$2") on 40,000 generated names', () => {
    const random = seededRandom(22);
    const alphabet = ['a', 'b', 'z', 'q', '1', '2', '9', '.', '.', '-', ' ', ':', 'é', 'A'];
    for (let run = 0; run < 40_000; run += 1) {
      const name = randomText(random, alphabet, 14);
      expect(hyphenateLetterNumberRuns(name), name).toBe(
        name.replaceAll(/([a-z]+)(\d+(?:\.\d+)?)/g, '$1-$2'),
      );
    }
  });

  it.each([
    ['qwen3', 'qwen-3'],
    ['model2.1', 'model-2.1'],
    ['llama3.1:8b', 'llama-3.1:8b'],
    ['gemma', 'gemma'],
    ['', ''],
  ])('%j gives %j', (name, expected) => {
    expect(hyphenateLetterNumberRuns(name)).toBe(expected);
  });

  // The pattern took 1.2 s on 64,000 letters and about 12 s on this input (old).
  it('reads 200,000 letters with no digit in under 500 ms', () => {
    const hostile = 'a'.repeat(200_000);
    within500ms(() => expect(hyphenateLetterNumberRuns(hostile)).toBe(hostile));
  });

  it('reads 200,000 non-letters in under 500 ms', () => {
    const hostile = '1-'.repeat(100_000);
    within500ms(() => expect(hyphenateLetterNumberRuns(hostile)).toBe(hostile));
  });
});

describe('occurrence index', () => {
  it('lists overlapping needles and answers first/last queries like a linear search', () => {
    const random = seededRandom(23);
    for (let run = 0; run < 2_000; run += 1) {
      const text = randomText(random, ['a', 'b', '<', '>'], 20);
      const positions = findOccurrences(text, 'a');
      const expected = [...text].flatMap((character, index) => (character === 'a' ? [index] : []));
      expect(positions).toEqual(expected);
      for (let probe = -1; probe <= text.length + 1; probe += 1) {
        expect(firstAtOrAfter(positions, probe)).toBe(expected.find((at) => at >= probe) ?? -1);
        expect(lastAtOrBefore(positions, probe)).toBe(
          [...expected].reverse().find((at) => at <= probe) ?? -1,
        );
      }
    }
  });

  it('finds needles that overlap themselves', () => {
    expect(findOccurrences('aaaa', 'aa')).toEqual([0, 1, 2]);
  });
});
