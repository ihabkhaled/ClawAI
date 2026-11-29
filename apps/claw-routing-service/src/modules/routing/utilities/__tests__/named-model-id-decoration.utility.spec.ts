import { describe, expect, it } from 'vitest';
import { modelIdDecorationSteps } from '../named-model-id-decoration.utility';

// The three patterns this replaced, applied one after another to the phrase, are the
// oracle. Small generated inputs keep them fast; the hostile input is 200,000
// characters of whitespace that does not end the phrase (old: 18 s, 20 s and 19 s,
// measured 2026-11-29 on Node 24).
const OLD_DECORATIONS: readonly RegExp[] = [
  /\s+\d{8}$/u,
  /\s+\d{4}\s+\d{2}\s+\d{2}$/u,
  /\s+(?:latest|preview|exp|experimental|cloud)$/u,
];

function oldSteps(phrase: string): string[] {
  const steps: string[] = [];
  let current = phrase;
  for (const decoration of OLD_DECORATIONS) {
    current = current.replace(decoration, '');
    steps.push(current);
  }
  return steps;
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
  ' ',
  ' ',
  '  ',
  '\t',
  '\n',
  String.fromCodePoint(0xa0),
  String.fromCodePoint(0x3000),
  '0',
  '1',
  '2',
  '9',
  '12',
  '2024',
  '20240806',
  '123456789',
  'latest',
  'preview',
  'exp',
  'experimental',
  'cloud',
  'gpt',
  '4o',
  'x',
  'é',
  '٣',
];

function randomPhrase(random: () => number): string {
  let phrase = '';
  for (let count = Math.floor(random() * 11); count > 0; count -= 1) {
    phrase += PIECES[Math.floor(random() * PIECES.length)] ?? '';
  }
  return phrase;
}

describe('modelIdDecorationSteps', () => {
  it('matches the three old patterns applied in turn, on 60,000 generated phrases', () => {
    const random = seededRandom(31);
    let changed = 0;
    for (let run = 0; run < 60_000; run += 1) {
      const phrase = randomPhrase(random);
      const steps = modelIdDecorationSteps(phrase);
      expect(steps, JSON.stringify(phrase)).toEqual(oldSteps(phrase));
      changed += steps.some((step) => step !== phrase) ? 1 : 0;
    }
    // The generator must reach every decoration often, or the parity proves little.
    expect(changed).toBeGreaterThan(3000);
  });

  it.each([
    ['gpt 4o 20240806', ['gpt 4o', 'gpt 4o', 'gpt 4o']],
    ['gpt 4o 2024 08 06', ['gpt 4o 2024 08 06', 'gpt 4o', 'gpt 4o']],
    [
      'gemini 2 5 flash preview',
      ['gemini 2 5 flash preview', 'gemini 2 5 flash preview', 'gemini 2 5 flash'],
    ],
    ['gemini 2 5 pro exp', ['gemini 2 5 pro exp', 'gemini 2 5 pro exp', 'gemini 2 5 pro']],
    ['claude opus 4 latest', ['claude opus 4 latest', 'claude opus 4 latest', 'claude opus 4']],
    ['latest', ['latest', 'latest', 'latest']],
    ['grok 3 mini', ['grok 3 mini', 'grok 3 mini', 'grok 3 mini']],
    ['x 123456789', ['x 123456789', 'x 123456789', 'x 123456789']],
    ['', ['', '', '']],
  ])('%j gives %j', (phrase, expected) => {
    expect(modelIdDecorationSteps(phrase)).toEqual(expected);
  });

  it('reads 200,000 spaces that do not end the phrase in under 500 ms', () => {
    for (const hostile of [
      `${' '.repeat(200_000)}x`,
      `${' '.repeat(200_000)}12345678 x`,
      `x${' 1'.repeat(100_000)} x`,
    ]) {
      const started = performance.now();
      expect(modelIdDecorationSteps(hostile)).toEqual([hostile, hostile, hostile]);
      expect(performance.now() - started).toBeLessThan(500);
    }
  });

  it('still strips a decoration that sits after 200,000 spaces', () => {
    const started = performance.now();
    const hostile = `${' '.repeat(200_000)}latest`;
    expect(modelIdDecorationSteps(hostile)[2]).toBe('');
    expect(performance.now() - started).toBeLessThan(500);
  });
});
