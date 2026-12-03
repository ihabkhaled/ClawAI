import { createHash } from 'node:crypto';

import { SENSITIVITY_PRE_FILTER_PATTERNS } from '../../constants/memory-sensitivity.constants';
import { findJwtSpans } from '../jwt-span.utility';
import { maskSecrets } from '../mask-secrets.utility';
import { replaceSpans } from '../replace-spans.utility';

/** The regex `findJwtSpans` replaced (memory-sensitivity.constants.ts until 2026-11-29). */
const OLD_JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

/**
 * The old card regex, `\b(?:\d[ -]?){13,19}\b`, is what security/detect-unsafe-regex refuses, so it
 * cannot sit in this file either. Its spans over the 8,000 `cardCase` inputs of seed 4111 were
 * hashed offline (SHA-256 of `JSON.stringify` of `[start, end]` pairs per input, 857 matches);
 * an offline sweep of 300,000 more inputs found no difference from the new regex.
 */
const OLD_CARD_SPANS_SHA256 = '7e35f7074a49df1cdbce564ed83fde2b33ae81a51b1909bb0e57bcbd65760d91';

function patternNamed(name: string): RegExp {
  const pattern = SENSITIVITY_PRE_FILTER_PATTERNS.find((entry) => entry.name === name)?.pattern;
  if (!(pattern instanceof RegExp)) throw new Error(`${name} is not a regex`);
  return pattern;
}

/** Small deterministic PRNG so a failing case can be replayed from its seed. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)] as T;
}

function repeatPick(random: () => number, items: readonly string[], max: number): string {
  const length = Math.floor(random() * (max + 1));
  return Array.from({ length }, () => pick(random, items)).join('');
}

const RUN_CHARS = ['a', 'Z', '0', '9', '_', '-', 'e', 'y', 'J'];
const NOISE = ['eyJ', '.', ' ', '*', '-', '_', 'x', '#', '..', 'eyJ-', '\n', 'é'];
const DIGITS = ['0', '1', '2', '4', '7', '9'];
const CARD_GLUE = [' ', '-', '', '', '  ', '--', 'a', '_', '.', '\n', ' -'];

/** Free mixes of the prefix, runs, dots and separators. */
function freeJwtCase(random: () => number): string {
  const tokens = 4 + Math.floor(random() * 20);
  return Array.from({ length: tokens }, () =>
    random() < 0.5 ? pick(random, NOISE) : repeatPick(random, RUN_CHARS, 14),
  ).join('');
}

/** Near-JWTs: three runs around the ten-character threshold, hyphens at the edges. */
function shapedJwtCase(random: () => number): string {
  const segment = (): string => {
    const body = repeatPick(random, RUN_CHARS, 4) + 'a'.repeat(6 + Math.floor(random() * 6));
    return random() < 0.3 ? `${body}-` : body;
  };
  const head = random() < 0.5 ? pick(random, NOISE) : repeatPick(random, RUN_CHARS, 3);
  const tail = random() < 0.5 ? pick(random, NOISE) : repeatPick(random, RUN_CHARS, 3);
  const joiner = (): string => (random() < 0.85 ? '.' : pick(random, ['..', '-', ' ']));
  return `${head}eyJ${segment()}${joiner()}${segment()}${joiner()}${segment()}${tail}`;
}

/** Digit groups of every length around 13–19, glued by spaces, hyphens and word characters. */
function cardCase(random: () => number): string {
  const groups = 1 + Math.floor(random() * 6);
  return Array.from(
    { length: groups },
    () => pick(random, CARD_GLUE) + repeatPick(random, DIGITS, 8),
  ).join('');
}

function oldSpans(regex: RegExp, text: string): Array<{ start: number; end: number }> {
  return [...text.matchAll(regex)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** maskSecrets as it was: every pattern a regex, the JWT one included. */
function oldMaskSecrets(content: string): { masked: string; matched: string[] } {
  const mask = (match: string): string =>
    match.length <= 6
      ? '*'.repeat(match.length)
      : `${match.slice(0, 2)}${'*'.repeat(match.length - 6)}${match.slice(-4)}`;
  const matched: string[] = [];
  let masked = content;
  for (const { name, pattern, accept } of SENSITIVITY_PRE_FILTER_PATTERNS) {
    // The private key finder has its own spec (private-key-mask.spec.ts); no input here has armor.
    if (name === 'private_key_block') continue;
    const regex = typeof pattern === 'function' ? OLD_JWT : pattern;
    let hit = false;
    masked = masked.replaceAll(regex, (match) => {
      if (accept !== undefined && !accept(match)) return match;
      hit = true;
      return mask(match);
    });
    if (hit) matched.push(name);
  }
  return { masked, matched };
}

// Secret-shaped values are assembled at run time, never written whole (no fake JWT or AWS key
// literal in the repository).
const REAL_JWT = [
  'ey',
  'J',
  'hbGci9',
  'x'.repeat(24),
  '.',
  'ey',
  'J',
  'z'.repeat(30),
  '.',
  'Q'.repeat(28),
  'R8U',
].join('');
const AWS_KEY = ['AK', 'IA', '1234567890', 'ABCDEF'].join('');

describe('findJwtSpans', () => {
  it('finds exactly what the old regex found, on 6,000 generated inputs', () => {
    const random = rng(20_261_129);
    let matches = 0;
    for (let index = 0; index < 6_000; index += 1) {
      const text = index % 2 === 0 ? freeJwtCase(random) : shapedJwtCase(random);
      const expected = oldSpans(OLD_JWT, text);
      matches += expected.length;
      expect({ text, spans: findJwtSpans(text) }).toEqual({ text, spans: expected });
    }
    // The generator must reach the matching branch often, or the parity proves little.
    expect(matches).toBeGreaterThan(500);
  });

  it('keeps the edge cases of the regex', () => {
    expect(findJwtSpans(`token ${REAL_JWT} end`)).toEqual([{ start: 6, end: 6 + REAL_JWT.length }]);
    // A word character before the prefix is no word boundary.
    expect(findJwtSpans(`x${REAL_JWT}`)).toEqual([]);
    // A hyphen is: the match starts after it.
    expect(findJwtSpans(`a-${REAL_JWT}`)).toEqual([{ start: 2, end: 2 + REAL_JWT.length }]);
    // A signature that ends in hyphens stops at its last word boundary.
    expect(findJwtSpans('eyJaaaaaaaaaa.bbbbbbbbbb.cccccccccc--')).toEqual([{ start: 0, end: 35 }]);
    // Nine characters after the prefix is one short.
    expect(findJwtSpans('eyJaaaaaaaaa.bbbbbbbbbb.cccccccccc')).toEqual([]);
    expect(findJwtSpans('eyJaaaaaaaaaa..bbbbbbbbbb.cccccccccc')).toEqual([]);
    expect(findJwtSpans(`${REAL_JWT} ${REAL_JWT}`)).toHaveLength(2);
  });

  it('stays linear on 250,000 characters of hostile runs (the memory content cap)', () => {
    const hostile = [
      'eyJ-'.repeat(62_500),
      `eyJ${'a'.repeat(20)}.${'b'.repeat(20)}.${'-'.repeat(249_950)}`,
      `${'eyJaaaaaaaaaa.'.repeat(17_857)}x`,
    ];
    for (const text of hostile) {
      const started = performance.now();
      findJwtSpans(text);
      expect(performance.now() - started).toBeLessThan(500);
    }
  });
});

describe('the credit_card regex without its nested quantifier', () => {
  const card = patternNamed('credit_card');

  it('finds exactly the old spans on 8,000 generated inputs (golden digest)', () => {
    const random = rng(4111);
    const all: number[][][] = [];
    for (let index = 0; index < 8_000; index += 1) {
      all.push([...cardCase(random).matchAll(card)].map((m) => [m.index, m.index + m[0].length]));
    }
    expect(all.flat()).toHaveLength(857);
    expect(createHash('sha256').update(JSON.stringify(all)).digest('hex')).toBe(
      OLD_CARD_SPANS_SHA256,
    );
  });

  it('keeps the edge cases of the old regex', () => {
    const spans = (text: string): number[][] =>
      [...text.matchAll(card)].map((m) => [m.index, m.index + m[0].length]);
    // A trailing separator is not part of the number.
    expect(spans('4111 1111 1111 1111 ')).toEqual([[0, 19]]);
    expect(spans('x4111111111111111')).toEqual([]);
    // Twenty digits in a row: no 13–19 digit run ends at a boundary.
    expect(spans('12345678901234567890')).toEqual([]);
    expect(spans('123456789012')).toEqual([]);
  });

  it('stays linear on 250,000 characters of digits and separators', () => {
    const cases: Array<[string, number]> = [
      // 19 digits with their separators per match, then one of 18 digits.
      ['1 '.repeat(125_000), 6_579],
      ['1-'.repeat(125_000), 6_579],
      ['9'.repeat(250_000), 0],
    ];
    for (const [text, count] of cases) {
      const started = performance.now();
      const found = [...text.matchAll(card)];
      expect(performance.now() - started).toBeLessThan(500);
      expect(found).toHaveLength(count);
    }
  });
});

describe('maskSecrets with the scanners', () => {
  it('masks exactly as the all-regex version did, on 3,000 generated inputs', () => {
    const random = rng(7);
    const secrets = [
      REAL_JWT,
      AWS_KEY,
      '4111 1111 1111 1111',
      '4111-1111-1111-1111',
      '123-45-6789',
    ];
    for (let index = 0; index < 3_000; index += 1) {
      const middle = random() < 0.4 ? pick(random, secrets) : cardCase(random);
      const text = `${shapedJwtCase(random)} ${middle} ${freeJwtCase(random)}`;
      expect(maskSecrets(text)).toEqual(oldMaskSecrets(text));
    }
  });

  it('masks a real JWT in place and names it', () => {
    const text = `Bearer ${REAL_JWT}.`;
    const result = maskSecrets(text);
    expect(result.matched).toEqual(['jwt']);
    expect(result.masked).toHaveLength(text.length);
    expect(result.masked).not.toContain('hbGci9');
    expect(result.masked.startsWith('Bearer ey')).toBe(true);
    expect(result.masked.endsWith('R8U.')).toBe(true);
  });

  it('masks 250,000 characters of eyJ- runs in well under a second', () => {
    const started = performance.now();
    const result = maskSecrets('eyJ-'.repeat(62_500));
    expect(performance.now() - started).toBeLessThan(500);
    expect(result.matched).toEqual([]);
  });
});

describe('replaceSpans', () => {
  it('equals replaceAll with a replacer function', () => {
    const text = 'one two three two one';
    const first = text.indexOf('two');
    const second = text.indexOf('two', first + 1);
    const spans = [
      { start: first, end: first + 3 },
      { start: second, end: second + 3 },
    ];
    const upper = (match: string): string => match.toUpperCase();
    expect(replaceSpans(text, spans, upper)).toBe(text.replaceAll('two', upper));
    expect(replaceSpans(text, [], upper)).toBe(text);
    // A `$` in the replacement is inserted as is, as with a replacer function.
    expect(replaceSpans('ab', [{ start: 0, end: 1 }], () => '$&')).toBe('$&b');
  });
});
