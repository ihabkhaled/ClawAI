import { trimEndWhere, trimStartWhere, trimWhere } from '../trim-characters.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The end-anchored regexes these trims replaced in threads-service (2026-11-29). Each cost the
// square of a run that does not reach the end; on short texts they are the reference.
const OLD_TRAILING_SLASHES = /\/+$/u;
const OLD_SLUG_EDGES = /^-+|-+$/gu;
const OLD_SLUG_TAIL = /-+$/gu;
const OLD_LINK_PUNCTUATION = /[.,;:!?]+$/u;
const OLD_TRAILING_PUNCTUATION = /[\p{P}\p{S}]+$/u;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const isSlash = (codePoint: string): boolean => codePoint === '/';
const isDash = (codePoint: string): boolean => codePoint === '-';
const isLinkPunctuation = (codePoint: string): boolean =>
  codePoint.length === 1 && '.,;:!?'.includes(codePoint);
const isPunctuation = (codePoint: string): boolean => /^[\p{P}\p{S}]$/u.test(codePoint);

const PIECES = [
  '/',
  '-',
  '.',
  ',',
  ';',
  ':',
  '!',
  '?',
  '$',
  '€',
  '。',
  '\u{1F600}',
  '\u{1D538}',
  '\u{1F1EA}',
  '\uD83D',
  '\uDE00',
  'a',
  'ب',
  ' ',
  '1',
];

describe('trims made of loops give what the end-anchored regexes gave', () => {
  it.each([
    ['trailing slashes', OLD_TRAILING_SLASHES, isSlash],
    ['link punctuation', OLD_LINK_PUNCTUATION, isLinkPunctuation],
    ['punctuation and symbols, by code point', OLD_TRAILING_PUNCTUATION, isPunctuation],
  ])('%s on 20,000 generated texts', (_name, pattern, predicate) => {
    for (const text of parityCases(3, PIECES, 12, 20_000)) {
      expect(trimEndWhere(text, predicate), JSON.stringify(text)).toBe(text.replace(pattern, ''));
    }
  });

  it('slug edges on generated texts', () => {
    for (const text of parityCases(4, PIECES, 12, 20_000)) {
      expect(trimWhere(text, isDash)).toBe(text.replaceAll(OLD_SLUG_EDGES, ''));
      expect(trimEndWhere(text, isDash)).toBe(text.replaceAll(OLD_SLUG_TAIL, ''));
      expect(trimStartWhere(text, isDash)).toBe(text.replace(/^-+/u, ''));
    }
  });

  it.each([
    ['slashes', `${'/'.repeat(HOSTILE_CHARS)}a`, isSlash],
    ['dashes', `http://${'-'.repeat(HOSTILE_CHARS)}a`, isDash],
    ['dots', `${'.'.repeat(HOSTILE_CHARS)}a`, isLinkPunctuation],
    [
      'symbols',
      `${'/'.repeat(HOSTILE_CHARS / 2)}${'\u{1F600}'.repeat(HOSTILE_CHARS / 4)}a`,
      isPunctuation,
    ],
  ])('trims 200,000 %s that do not reach the end within the budget', (_name, text, predicate) => {
    expect(elapsedMs(() => trimWhere(text, predicate))).toBeLessThan(BUDGET_MS);
    expect(trimEndWhere(text, predicate)).toBe(text);
  });
});
