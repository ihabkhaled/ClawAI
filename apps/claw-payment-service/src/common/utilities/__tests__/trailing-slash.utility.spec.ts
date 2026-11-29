import { describe, expect, it } from 'vitest';
import { trimTrailingSlashes } from '../trailing-slash.utility';

// Checked against the pattern it replaced on many small generated inputs (small, so
// the old pattern stays fast), then timed on a hostile 200,000-character input.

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

describe('trimTrailingSlashes', () => {
  it('matches text.replace(/\\/+$/, "") on 20,000 generated strings', () => {
    const random = seededRandom(11);
    for (let run = 0; run < 20_000; run += 1) {
      const text = randomText(random, ['/', '/', '/', 'a', ':', '.', ' ', '\\', 'é'], 12);
      expect(trimTrailingSlashes(text), text).toBe(text.replace(/\/+$/, ''));
    }
  });

  it.each([
    ['https://api.example.test///', 'https://api.example.test'],
    ['https://api.example.test', 'https://api.example.test'],
    ['///', ''],
    ['', ''],
    ['a//b/', 'a//b'],
  ])('%j gives %j', (input, expected) => {
    expect(trimTrailingSlashes(input)).toBe(expected);
  });

  // The pattern this replaced took 12 s on this input (measured 2026-11-29, Node 24).
  it('trims 200,000 slashes that do not end the text in under 500 ms', () => {
    const hostile = `${'/'.repeat(200_000)}x`;
    const started = performance.now();
    expect(trimTrailingSlashes(hostile)).toBe(hostile);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
