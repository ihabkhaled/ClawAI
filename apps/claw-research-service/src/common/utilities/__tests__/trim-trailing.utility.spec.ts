import { describe, expect, it } from 'vitest';

import { trimTrailing } from '../trim-trailing.utility';

// Every string of up to 6 characters drawn from these (55,987), so the old patterns stay instant.
const ALPHABET = ['/', '.', '-', 'a', ' ', 'é'];

function allStrings(maxLength: number): string[] {
  let level = [''];
  const all = [''];
  for (let length = 1; length <= maxLength; length += 1) {
    level = level.flatMap((prefix) => ALPHABET.map((char) => `${prefix}${char}`));
    all.push(...level);
  }
  return all;
}

const STRINGS = allStrings(6);

describe('trimTrailing matches the patterns it replaced', () => {
  it('equals replace(/\\/+$/u) on every short string', () => {
    for (const value of STRINGS) {
      expect(trimTrailing(value, '/')).toBe(value.replace(/\/+$/u, ''));
    }
  });

  it('equals replace(/\\/+$/) on every short string', () => {
    for (const value of STRINGS) {
      expect(trimTrailing(value, '/')).toBe(value.replace(/\/+$/, ''));
    }
  });

  it('equals replace(/[.-]+$/u) on every short string', () => {
    for (const value of STRINGS) {
      expect(trimTrailing(value, '.-')).toBe(value.replace(/[.-]+$/u, ''));
    }
  });

  it('returns the same string when nothing trails', () => {
    const value = 'https://a.example/x';
    expect(trimTrailing(value, '/')).toBe(value);
  });
});

describe('trimTrailing on hostile input (the old patterns took 11 s at this size)', () => {
  it.each([
    ['200,000 slashes and a letter', `${'/'.repeat(200_000)}a`, '/'],
    ['200,000 trailing slashes', `a${'/'.repeat(200_000)}`, '/'],
    ['200,000 dots and dashes and a letter', `a${'.-'.repeat(100_000)}b`, '.-'],
  ])('%s: under 500 ms', (_name, value, characters) => {
    const started = performance.now();
    const trimmed = trimTrailing(value, characters);
    expect(performance.now() - started).toBeLessThan(500);
    expect(characters.includes(trimmed.at(-1) ?? '')).toBe(false);
  });
});
