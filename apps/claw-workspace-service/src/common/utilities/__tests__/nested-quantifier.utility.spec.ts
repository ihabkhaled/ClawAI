import { compilePolicyPattern, isPolicyPatternSafe } from '../policy-regex.utility';
import { hasSuspiciousNestedQuantifier } from '../nested-quantifier.utility';
import { allTexts, elapsedMs, sampleTexts } from './text-samples.helper';

// The check this replaced, kept here only to prove the scan answers the same. It is
// super-linear, so it only ever sees the short generated patterns below.
const FORMER_CHECK = /(\(.*\+\).*\+|\(.*\*\).*\*|\(.*\+\).*\{)/;

function mismatches(texts: readonly string[]): string[] {
  return texts.filter((text) => hasSuspiciousNestedQuantifier(text) !== FORMER_CHECK.test(text));
}

describe('hasSuspiciousNestedQuantifier', () => {
  it.each(['(a+)+', '(a*)*', '(a+){2,}', '^(x+)+$', '(\\d+)+y', '((a+)b)+', '(+)+'])(
    'flags %s',
    (pattern) => {
      expect(hasSuspiciousNestedQuantifier(pattern)).toBe(true);
    },
  );

  it.each(['^DRAFT$', '^(SUMMARIZE|DRAFT)$', 'a+b*', '(a)+', '(a+)', '(a*)+', '(a+)\n+', ''])(
    'passes %j',
    (pattern) => {
      expect(hasSuspiciousNestedQuantifier(pattern)).toBe(false);
    },
  );

  it('answers as the former check on every pattern of up to 6 characters', () => {
    const texts = allTexts(['(', ')', '+', '*', '{', 'a', '\n'], 6);
    expect(texts.length).toBeGreaterThan(130_000);
    expect(mismatches(texts)).toEqual([]);
  });

  it('answers as the former check on 30,000 generated patterns, line breaks included', () => {
    const alphabet = [
      '(',
      ')',
      '+',
      '*',
      '{',
      'a',
      '\\',
      '+)',
      '*)',
      '\n',
      '\r',
      '\u2028',
      '\u2029',
    ];
    expect(mismatches(sampleTexts(alphabet, 30_000, 24))).toEqual([]);
  });

  // The former check took 41 seconds on 200,000 "(" (measured 2026-11-29).
  it.each([
    ['(', '('.repeat(200_000)],
    ['(\\n', '(\n'.repeat(100_000)],
    ['(+)a', `${'(+)'.repeat(66_666)}a`],
    ['(*)', '(*)'.repeat(66_667)],
  ])('answers 200,000 characters of %s in under 500 ms', (_name, input) => {
    expect(elapsedMs(hasSuspiciousNestedQuantifier, input)).toBeLessThan(500);
  });

  it('still makes the policy DTO checks refuse the shape', () => {
    expect(isPolicyPatternSafe('(a+)+')).toBe(false);
    expect(isPolicyPatternSafe('^DRAFT$')).toBe(true);
    expect(() => compilePolicyPattern('(a*)*')).toThrow('suspicious nested quantifiers');
  });
});
