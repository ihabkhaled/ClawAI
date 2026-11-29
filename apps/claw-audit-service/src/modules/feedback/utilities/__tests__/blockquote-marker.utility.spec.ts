import { stripBlockquoteMarkers } from '../blockquote-marker.utility';
import { allTexts, elapsedMs, sampleTexts } from './text-samples.helper';

// The pattern this replaced, kept here only to prove the scan answers the same on short texts.
const FORMER_PATTERN = /^\s*>\s+/gm;

function mismatches(texts: readonly string[]): string[] {
  return texts.filter(
    (text) => stripBlockquoteMarkers(text) !== text.replaceAll(FORMER_PATTERN, ''),
  );
}

describe('stripBlockquoteMarkers', () => {
  it.each([
    ['> quoted', 'quoted'],
    ['> a\n> b\nc', 'a\nb\nc'],
    ['  >  indented', 'indented'],
    ['>no space', '>no space'],
    ['a > b', 'a > b'],
    ['\n\n> after blank lines', 'after blank lines'],
    ['> \n> \nend', 'end'],
  ])('reads %j as %j', (text, expected) => {
    expect(stripBlockquoteMarkers(text)).toBe(expected);
  });

  it('answers as the former pattern on every text of up to 7 pieces', () => {
    const texts = allTexts(['>', ' ', '\n', '\r', 'a', '\t'], 7);
    expect(texts.length).toBeGreaterThan(330_000);
    expect(mismatches(texts)).toEqual([]);
  });

  it('answers as the former pattern on 40,000 generated texts with every kind of break', () => {
    const alphabet = [
      '>',
      '> ',
      ' ',
      '\n',
      '\r\n',
      '\u2028',
      '\u2029',
      '\u00a0',
      '\u3000',
      'a',
      '\v',
    ];
    expect(mismatches(sampleTexts(alphabet, 40_000, 18))).toEqual([]);
  });

  // The former pattern took 18 seconds on 200,000 newlines ending in a letter (2026-11-29).
  it.each([
    ['newlines', `${'\n'.repeat(199_999)}x`],
    ['spaced newlines', `${' \n'.repeat(99_999)}x `],
    ['markers without a space', '\n>'.repeat(100_000)],
    ['quoted lines', '> q\n'.repeat(50_000)],
  ])('reads 200,000 characters of %s in under 500 ms', (_name, input) => {
    expect(elapsedMs(stripBlockquoteMarkers, input)).toBeLessThan(500);
  });
});
