import { describe, expect, it } from 'vitest';
import { outerBraceSpan } from '../brace-span.utility';
import { caseFoldedWordEnd, isSameCodePointIgnoringCase } from '../case-fold.utility';
import { trimEdgeCharacters } from '../edge-trim.utility';
import { trimTrailingSlashes } from '../trailing-slash.utility';

// Each helper is checked against the regular expression it replaced, on many small
// generated inputs (small, so the old pattern stays fast), then timed on a hostile
// 200,000-character input. Old times at that size, measured 2026-11-29 on Node 24,
// are in the comments.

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

const KELVIN_SIGN = String.fromCodePoint(0x212a);

/** A literal matching exactly one sample code point under `iu` (raw characters inside). */
const ORACLE_BY_CHARACTER: ReadonlyMap<string, RegExp> = new Map([
  ['a', /^a$/iu],
  ['A', /^A$/iu],
  ['k', /^k$/iu],
  ['K', /^K$/iu],
  ['s', /^s$/iu],
  ['S', /^S$/iu],
  ['i', /^i$/iu],
  ['I', /^I$/iu],
  ['1', /^1$/iu],
  ['-', /^-$/iu],
  [' ', /^ $/iu],
  ['ſ', /^ſ$/iu],
  [KELVIN_SIGN, /^K$/iu],
  ['ß', /^ß$/iu],
  ['ẞ', /^ẞ$/iu],
  ['Σ', /^Σ$/iu],
  ['σ', /^σ$/iu],
  ['ς', /^ς$/iu],
  ['İ', /^İ$/iu],
  ['ı', /^ı$/iu],
  ['é', /^é$/iu],
  ['É', /^É$/iu],
  ['😀', /^😀$/iu],
  ['Ꭰ', /^Ꭰ$/iu],
  ['ꭰ', /^ꭰ$/iu],
  ['𐐀', /^𐐀$/iu],
  ['𐐨', /^𐐨$/iu],
  ['ǅ', /^ǅ$/iu],
  ['ǆ', /^ǆ$/iu],
  ['Ǆ', /^Ǆ$/iu],
]);

/** Sticky `iu` literals for the words the sticky parity looks for. */
const WORD_ORACLES: ReadonlyMap<string, RegExp> = new Map([
  ['sonnet', /sonnet/iuy],
  ['kimi', /kimi/iuy],
  ['ſk', /ſk/iuy],
  [`é${KELVIN_SIGN}`, /éK/iuy],
  ['a😀', /a😀/iuy],
  ['4s', /4s/iuy],
  ['S', /S/iuy],
  ['k', /k/iuy],
]);

function within500ms(run: () => unknown): void {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(500);
}

describe('trimTrailingSlashes', () => {
  it('matches /\\/+$/ and /\\/+$/u on 20,000 generated strings', () => {
    const random = seededRandom(1);
    for (let run = 0; run < 20_000; run += 1) {
      const text = randomText(random, ['/', '/', '/', 'a', ':', '.', ' ', '\\', 'é'], 12);
      expect(trimTrailingSlashes(text), text).toBe(text.replace(/\/+$/, ''));
      expect(trimTrailingSlashes(text), text).toBe(text.replace(/\/+$/u, ''));
    }
  });

  it.each([
    ['https://api.example.test///', 'https://api.example.test'],
    ['https://api.example.test', 'https://api.example.test'],
    ['///', ''],
    ['', ''],
    ['a//b/', 'a//b'],
  ])('%j → %j', (input, expected) => {
    expect(trimTrailingSlashes(input)).toBe(expected);
  });

  it('trims 200,000 slashes that do not end the text in under 500 ms (old: 12.6 s)', () => {
    const hostile = `${'/'.repeat(200_000)}x`;
    within500ms(() => expect(trimTrailingSlashes(hostile)).toBe(hostile));
  });
});

describe('outerBraceSpan', () => {
  it('matches text.match(/\\{[\\s\\S]*\\}/)?.[0] on 20,000 generated strings', () => {
    const random = seededRandom(2);
    for (let run = 0; run < 20_000; run += 1) {
      const text = randomText(random, ['{', '}', 'a', '"', ' ', '\n', ':', '[', ']', '{'], 14);
      expect(outerBraceSpan(text), text).toBe(text.match(/\{[\s\S]*\}/)?.[0] ?? null);
    }
  });

  it.each([
    ['Here: {"provider":"GEMINI"} done', '{"provider":"GEMINI"}'],
    ['{"a":1} and then {b}', '{"a":1} and then {b}'],
    ['} before {', null],
    ['no braces', null],
  ])('%j → %j', (input, expected) => {
    expect(outerBraceSpan(input)).toBe(expected);
  });

  it('reads 200,000 "{" with no "}" in under 500 ms (old: 11.1 s)', () => {
    within500ms(() => expect(outerBraceSpan('{'.repeat(200_000))).toBeNull());
  });
});

describe('trimEdgeCharacters', () => {
  const isRemainderEdge = (character: string): boolean =>
    /\s/u.test(character) || ',;:-'.includes(character);
  const isWordPunctuation = (character: string): boolean => ".'-".includes(character);

  it("matches /^[\\s,;:-]+|[\\s,;:-]+$/gu and /^[.'-]+|[.'-]+$/gu on 20,000 strings each", () => {
    const random = seededRandom(3);
    const alphabet = [
      ' ',
      '\t',
      '\n',
      String.fromCodePoint(0xa0),
      String.fromCodePoint(0x3000),
      ',',
      ';',
      ':',
      '-',
      '.',
      "'",
      'a',
      '😀',
      'é',
    ];
    for (let run = 0; run < 20_000; run += 1) {
      const text = randomText(random, alphabet, 12);
      expect(trimEdgeCharacters(text, isRemainderEdge), JSON.stringify(text)).toBe(
        text.replaceAll(/^[\s,;:-]+|[\s,;:-]+$/gu, ''),
      );
      expect(trimEdgeCharacters(text, isWordPunctuation), JSON.stringify(text)).toBe(
        text.replaceAll(/^[.'-]+|[.'-]+$/gu, ''),
      );
    }
  });

  it('trims a 200,000-character interior run of commas in under 500 ms (old: 22.0 s)', () => {
    const hostile = `x${','.repeat(200_000)}x`;
    within500ms(() => expect(trimEdgeCharacters(hostile, isRemainderEdge)).toBe(hostile));
  });

  it('trims a 200,000-character interior run of dots in under 500 ms (old: 16.2 s)', () => {
    const hostile = `x${'.'.repeat(200_000)}x`;
    within500ms(() => expect(trimEdgeCharacters(hostile, isWordPunctuation)).toBe(hostile));
  });
});

describe('case folding as a `iu` pattern folds', () => {
  const characters = [
    'a',
    'A',
    'k',
    'K',
    's',
    'S',
    'i',
    'I',
    '1',
    '-',
    ' ',
    'ſ',
    String.fromCodePoint(0x212a),
    'ß',
    'ẞ',
    'Σ',
    'σ',
    'ς',
    'İ',
    'ı',
    'é',
    'É',
    '😀',
    'Ꭰ',
    'ꭰ',
    '𐐀',
    '𐐨',
    'ǅ',
    'ǆ',
    'Ǆ',
  ];
  // One literal per sample, matching exactly that code point under `iu`: the oracle.
  // The first test proves each literal holds the character the list says it does.
  const oracles: ReadonlyArray<readonly [string, RegExp]> = characters.map((character) => [
    character,
    ORACLE_BY_CHARACTER.get(character) ?? /^$/u,
  ]);

  it('has an oracle literal for every sample character, holding that character', () => {
    for (const [character, oracle] of oracles) {
      expect(oracle.source, character).toBe(`^${character}$`);
      expect(oracle.flags).toBe('iu');
    }
  });

  it('treats every pair of sample code points as a `iu` literal does', () => {
    for (const [left, oracle] of oracles) {
      for (const right of characters) {
        expect(isSameCodePointIgnoringCase(left, right), `${left} ${right}`).toBe(
          oracle.test(right),
        );
      }
    }
  });

  it('finds a word where a sticky `iu` literal would, on 20,000 generated texts', () => {
    const random = seededRandom(4);
    const alphabet = [
      'a',
      'S',
      's',
      'ſ',
      'k',
      String.fromCodePoint(0x212a),
      'K',
      'é',
      '😀',
      ' ',
      '4',
    ];
    const words = [...WORD_ORACLES.keys()];
    for (let run = 0; run < 20_000; run += 1) {
      const word = words[Math.floor(random() * words.length)] ?? 's';
      const sticky = WORD_ORACLES.get(word) ?? /s/iuy;
      const text = randomText(random, alphabet, 8);
      // A code-point boundary, as every caller passes (never inside a surrogate pair).
      const codePoints = [...text];
      const index = codePoints
        .slice(0, Math.floor(random() * (codePoints.length + 1)))
        .join('').length;
      sticky.lastIndex = index;
      const match = sticky.exec(text);
      expect(caseFoldedWordEnd(text, index, word), `${word} in ${text} at ${index}`).toBe(
        match === null ? -1 : index + match[0].length,
      );
    }
    for (const [word, sticky] of WORD_ORACLES) {
      expect(sticky.source).toBe(word);
    }
  });
});
