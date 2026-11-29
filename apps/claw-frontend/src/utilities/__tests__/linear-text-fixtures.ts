// Seeded inputs for the 2026-11-29 slow-regex parity tests: every run checks the same texts, and
// they stay short so the patterns being replaced (kept in the tests only) run fast on them.

/** A small seeded random generator (mulberry32). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** `count` texts of up to `maxTokens` tokens each, drawn from `tokens`. */
export function generateTexts(
  tokens: readonly string[],
  count: number,
  maxTokens: number,
  seed: number,
): string[] {
  const random = seededRandom(seed);
  return Array.from({ length: count }, () => {
    const length = Math.floor(random() * (maxTokens + 1));
    return Array.from({ length }, () => tokens[Math.floor(random() * tokens.length)] ?? '').join(
      '',
    );
  });
}

/** Spaces of every kind a regex `\s` matches, a line terminator or not, plus one it does not. */
export const SPACE_TOKENS: readonly string[] = [
  ' ',
  ' ',
  '  ',
  '\t',
  '\n',
  '\n\n',
  '\r',
  ' ',
  '　',
  ' ',
  '﻿',
  '᠎',
];

/** Milliseconds `run` takes. */
export function timeOf(run: () => unknown): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}
