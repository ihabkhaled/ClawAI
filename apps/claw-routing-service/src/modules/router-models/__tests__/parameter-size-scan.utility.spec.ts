import { describe, expect, it } from 'vitest';
import {
  findNamedActiveAmount,
  findNamedTotalSizes,
  hasNamedExpertLayout,
  readDecimalAmount,
  readRuntimeActiveSize,
  readRuntimeTotalSize,
} from '../utilities/parameter-size-scan.utility';
import {
  parseNamedParameterCount,
  parseParameterCountText,
} from '../utilities/model-parameter-count.utility';

// ─── The patterns the scans replaced, kept here only to prove they agree ─────
const OLD_NAMED_TOTAL = /(?<![a-z0-9.])(\d+\.?\d*)([bt])(?![a-z0-9])/g;
const OLD_NAMED_ACTIVE = /-a(\d+\.?\d*)b(?![a-z0-9])/;
const OLD_EXPERT_LAYOUT = /\d+b-\d+e(?![a-z0-9])/;
const OLD_RUNTIME_TOTAL = /^\s*(\d+\.?\d*)\s*([kmbt])\s*$/i;
const OLD_RUNTIME_ACTIVE = /^\s*(\d+\.?\d*)\s*([kmbt])\s*active\s*\)\s*$/i;

function token(match: RegExpExecArray | null): { amount: string; unit: string } | null {
  return match === null ? null : { amount: match[1] ?? '', unit: match[2] ?? '' };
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

const KEY_PIECES = [
  '0',
  '1',
  '7',
  '22',
  '235',
  '.',
  '.',
  'b',
  'b',
  't',
  'e',
  'a',
  '-a',
  '-',
  'x',
  'q',
  'bit',
  '16e',
  'b-',
  'llama',
  'qwen3',
  '_',
  ':',
  '/',
  'B',
  'T',
  'i',
  '-70b',
  '-2.4t',
  '-a3b',
  '-a22b',
  '-17b-16e',
  '-8b',
  '-7.b',
  '-a1.5b',
];
const RUNTIME_PIECES = [
  '0',
  '1',
  '7',
  '6',
  '37',
  '.',
  ' ',
  '  ',
  '\t',
  String.fromCodePoint(0xa0),
  'b',
  'B',
  'k',
  'K',
  'm',
  'M',
  't',
  'T',
  String.fromCodePoint(0x212a),
  'x',
  'active',
  'ACTIVE',
  'Active',
  'activ',
  ')',
  '))',
  'İ',
];

function randomText(random: () => number, pieces: readonly string[], maxPieces: number): string {
  let text = '';
  for (let count = Math.floor(random() * maxPieces); count >= 0; count -= 1) {
    text += pieces[Math.floor(random() * pieces.length)] ?? '';
  }
  return text;
}

/** `.NN` half the time, a bare `.` sometimes, otherwise nothing. */
function fractionPart(random: () => number): string {
  if (random() < 0.5) {
    return `.${String(Math.floor(random() * 100))}`;
  }
  return random() < 0.2 ? '.' : '';
}

/** A runtime-shaped size (`" 7.6 B"`, `"37B active)"`) with a random piece sometimes replaced. */
function runtimeShaped(random: () => number, active: boolean): string {
  const parts = [
    random() < 0.3 ? ' ' : '',
    String(Math.floor(random() * 700)),
    fractionPart(random),
    random() < 0.3 ? ' ' : '',
    'kmbtKMBTx'.charAt(Math.floor(random() * 9)),
    random() < 0.3 ? '\t' : '',
    active ? (random() < 0.8 ? 'active' : 'ACTIVE') : '',
    active ? (random() < 0.3 ? ' ' : '') : '',
    active ? (random() < 0.9 ? ')' : '') : '',
    random() < 0.3 ? ' ' : '',
  ];
  if (random() < 0.3) {
    parts[Math.floor(random() * parts.length)] = randomText(random, RUNTIME_PIECES, 2);
  }
  return parts.join('');
}

describe('parameter-size scans agree with the patterns they replaced', () => {
  it('model-name totals, active shares and expert layouts: 30,000 generated keys', () => {
    const random = seededRandom(20_261_129);
    let totals = 0;
    let actives = 0;
    let layouts = 0;
    for (let run = 0; run < 30_000; run += 1) {
      const key = randomText(random, KEY_PIECES, 10);
      const expected = [...key.matchAll(OLD_NAMED_TOTAL)].map((match) => token(match));
      const expectedActive = OLD_NAMED_ACTIVE.exec(key)?.[1] ?? null;
      const expectedLayout = OLD_EXPERT_LAYOUT.test(key);
      totals += expected.length;
      actives += expectedActive === null ? 0 : 1;
      layouts += expectedLayout ? 1 : 0;
      expect(findNamedTotalSizes(key), key).toEqual(expected);
      expect(findNamedActiveAmount(key), key).toBe(expectedActive);
      expect(hasNamedExpertLayout(key), key).toBe(expectedLayout);
    }
    // The generator must reach every match path often, or the parity proves little.
    expect(totals).toBeGreaterThan(5000);
    expect(actives).toBeGreaterThan(2000);
    expect(layouts).toBeGreaterThan(1000);
  });

  it('runtime size strings: 30,000 generated texts', () => {
    const random = seededRandom(7);
    let matched = 0;
    for (let run = 0; run < 30_000; run += 1) {
      const total = runtimeShaped(random, false);
      const active = runtimeShaped(random, true);
      const expectedTotal = token(OLD_RUNTIME_TOTAL.exec(total));
      const expectedActive = token(OLD_RUNTIME_ACTIVE.exec(active));
      matched += (expectedTotal === null ? 0 : 1) + (expectedActive === null ? 0 : 1);
      expect(readRuntimeTotalSize(total), JSON.stringify(total)).toEqual(expectedTotal);
      expect(readRuntimeActiveSize(active), JSON.stringify(active)).toEqual(expectedActive);
    }
    expect(matched).toBeGreaterThan(15_000);
  });

  it.each([
    ['qwen3-235b-a22b', [{ amount: '235', unit: 'b' }], '22', false],
    ['llama-4-scout-17b-16e-instruct', [{ amount: '17', unit: 'b' }], null, true],
    ['mixtral-8x7b', [], null, false],
    ['gemma-3n-e4b-it', [], null, false],
    ['llama-3.1-8b.q4', [{ amount: '8', unit: 'b' }], null, false],
    ['x-7.b', [{ amount: '7.', unit: 'b' }], null, false],
  ])('%s', (key, totals, active, expertLayout) => {
    expect(findNamedTotalSizes(key)).toEqual(totals);
    expect(findNamedActiveAmount(key)).toBe(active);
    expect(hasNamedExpertLayout(key)).toBe(expertLayout);
  });

  it('reads the number a size pattern read', () => {
    expect(readDecimalAmount('x7.6b', 1)).toEqual({ amount: '7.6', end: 4 });
    expect(readDecimalAmount('12.b', 0)).toEqual({ amount: '12.', end: 3 });
    expect(readDecimalAmount('b', 0)).toBeNull();
  });
});

describe('parameter-size scans on 200,000-character hostile inputs', () => {
  // Old patterns at this size (measured 2026-11-29, Node 24): runtime total 50.2 s, runtime
  // active 53.2 s, model-name totals 16.1 s, active share 14.1 s, expert layout 60.4 s.
  const digits = '0'.repeat(200_000);

  it.each([
    ['a runtime total with no unit', () => readRuntimeTotalSize(digits)],
    ['a runtime active share with no unit', () => readRuntimeActiveSize(`${digits} active)`)],
    ['model-name totals with no unit', () => findNamedTotalSizes(digits)],
    ['an active share with no unit', () => findNamedActiveAmount(`-a${digits}`)],
    ['an expert layout that never closes', () => hasNamedExpertLayout(`${digits}b-${digits}`)],
  ])('%s in under 500 ms', (_label, scan) => {
    const started = performance.now();
    const result = scan();
    expect(performance.now() - started).toBeLessThan(500);
    expect(
      result === null || result === false || (Array.isArray(result) && result.length === 0),
    ).toBe(true);
  });

  it('parses a runtime count and a model name of that size in under 500 ms', () => {
    const started = performance.now();
    expect(parseParameterCountText(`${digits}B (${digits}`)).toBeNull();
    expect(parseNamedParameterCount(`llama-${digits}`)).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});
