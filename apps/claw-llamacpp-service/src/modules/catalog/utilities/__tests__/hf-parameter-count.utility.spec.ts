import { describe, expect, it } from 'vitest';
import { findHfSizeToken, guessHfParameterCount } from '../hf-parameter-count.utility';

// The pattern both import sites used, kept here only to prove the scan agrees.
const OLD_SIZE_PATTERN = /(\d+)\.?(\d*)\s*[Bb]/;

/** The method both import sites carried before the shared utility. */
function oldGuess(tags: string[]): { label: string; billions: number } {
  for (const tag of tags) {
    const match = OLD_SIZE_PATTERN.exec(tag);
    if (match?.[1] !== undefined) {
      const size = match[2] ? `${match[1]}.${match[2]}` : match[1];
      return { label: `${size}B`, billions: Math.max(1, Math.round(Number(size))) };
    }
  }
  return { label: 'Unknown', billions: 7 };
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const PIECES = [
  '0',
  '1',
  '7',
  '70',
  '235',
  '.',
  '.',
  ' ',
  '  ',
  '\t',
  'b',
  'B',
  'x',
  '-',
  'q4',
  'gguf',
  'k',
  '1.5',
  '7b',
  'base',
  'e',
  String.fromCodePoint(0xa0),
  'llama',
  ':',
  '_',
];

function randomTag(random: () => number): string {
  let tag = '';
  for (let count = Math.floor(random() * 9); count >= 0; count -= 1) {
    tag += PIECES[Math.floor(random() * PIECES.length)] ?? '';
  }
  return tag;
}

describe('findHfSizeToken', () => {
  it('captures what /(\\d+)\\.?(\\d*)\\s*[Bb]/ captured, on 30,000 generated tags', () => {
    const random = seededRandom(20_261_129);
    let found = 0;
    for (let run = 0; run < 30_000; run += 1) {
      const tag = randomTag(random);
      const match = OLD_SIZE_PATTERN.exec(tag);
      const expected = match === null ? null : { whole: match[1], fraction: match[2] };
      found += expected === null ? 0 : 1;
      expect(findHfSizeToken(tag), JSON.stringify(tag)).toEqual(expected);
    }
    // The generator must reach the match path often, or the parity proves little.
    expect(found).toBeGreaterThan(8000);
  });

  it.each([
    ['7b', { whole: '7', fraction: '' }],
    ['1.5B', { whole: '1', fraction: '5' }],
    ['70 B', { whole: '70', fraction: '' }],
    ['7.b', { whole: '7', fraction: '' }],
    ['1.2.3b', { whole: '2', fraction: '3' }],
    ['q4_k_m', null],
    ['gguf', null],
  ])('%j → %j', (tag, expected) => {
    expect(findHfSizeToken(tag)).toEqual(expected);
  });

  it('reads a 200,000-digit tag with no "B" in under 500 ms', () => {
    // The old pattern, measured 2026-11-29 on Node 24: 1,000 digits 0.1 s, 2,000 1.0 s, 4,000 8.1 s,
    // 8,000 58 s (cubic), so 200,000 digits would not finish in any useful time.
    const started = performance.now();
    expect(findHfSizeToken('0'.repeat(200_000))).toBeNull();
    expect(findHfSizeToken(`${'1'.repeat(100_000)}.${'2'.repeat(99_999)}x`)).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('guessHfParameterCount', () => {
  it('guesses what the two import sites guessed, on 10,000 generated tag lists', () => {
    const random = seededRandom(7);
    for (let run = 0; run < 10_000; run += 1) {
      const tags = Array.from({ length: Math.floor(random() * 4) }, () => randomTag(random));
      expect(guessHfParameterCount(tags), JSON.stringify(tags)).toEqual(oldGuess(tags));
    }
  });

  it('reads the first tag that states a size, and "Unknown" (7B) when none does', () => {
    expect(guessHfParameterCount(['gguf', 'llama', '70b', '8b'])).toEqual({
      label: '70B',
      billions: 70,
    });
    expect(guessHfParameterCount(['0.5B'])).toEqual({ label: '0.5B', billions: 1 });
    expect(guessHfParameterCount(['gguf', 'text-generation'])).toEqual({
      label: 'Unknown',
      billions: 7,
    });
  });
});
