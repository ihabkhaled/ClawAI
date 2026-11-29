import { containsJwtShape } from '../jwt-shape.utility';
import { allTexts, elapsedMs, sampleTexts } from './text-samples.helper';

// Built from pieces so this file never holds a token-shaped literal.
const HEADER = ['ey', 'J'].join('');

// The pattern this replaced, kept here only to prove the scan answers the same on short texts.
const FORMER_PATTERN = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/;

function mismatches(texts: readonly string[]): string[] {
  return texts.filter((text) => containsJwtShape(text) !== FORMER_PATTERN.test(text));
}

describe('containsJwtShape', () => {
  it.each([
    `${HEADER}a.b.c`,
    `x${HEADER}a.b.c`,
    `{"t":"${HEADER}hd_r-1.p-y_2.s"}`,
    `${HEADER}${HEADER}a.b.c`,
    `${HEADER}.${HEADER}a.b.c`,
  ])('finds %s', (text) => {
    expect(containsJwtShape(text)).toBe(true);
  });

  it.each([
    '',
    HEADER,
    `${HEADER}.b.c`,
    `${HEADER}a..c`,
    `${HEADER}a.b.`,
    `${HEADER}a.b`,
    `${HEADER}a b.c.d`,
    `e y J a.b.c`,
  ])('does not find %j', (text) => {
    expect(containsJwtShape(text)).toBe(false);
  });

  it('answers as the former pattern on every text of up to 7 pieces', () => {
    const texts = allTexts([HEADER, 'a', '.', '-', ' '], 7);
    expect(texts.length).toBeGreaterThan(97_000);
    expect(mismatches(texts)).toEqual([]);
  });

  it('answers as the former pattern on 40,000 generated texts', () => {
    const alphabet = [
      HEADER,
      'e',
      'y',
      'J',
      'a',
      '0',
      '_',
      '-',
      '.',
      '..',
      ' ',
      '/',
      '"',
      `${HEADER}a.`,
    ];
    expect(mismatches(sampleTexts(alphabet, 40_000, 16))).toEqual([]);
  });

  // The former pattern took 8.8 seconds on 200,000 characters of repeated header (2026-11-29).
  it.each([
    ['header', HEADER.repeat(66_667)],
    ['header and dash', `${HEADER}a-`.repeat(40_000)],
    ['two segments', `${HEADER}a.b `.repeat(28_571)],
  ])('answers 200,000 characters of %s in under 500 ms', (_name, input) => {
    expect(elapsedMs(containsJwtShape, input)).toBeLessThan(500);
  });
});
