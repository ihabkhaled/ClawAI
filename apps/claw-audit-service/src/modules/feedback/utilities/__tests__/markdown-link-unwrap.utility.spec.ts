import { unwrapMarkdownLinks } from '../markdown-link-unwrap.utility';
import { allTexts, elapsedMs, sampleTexts } from './text-samples.helper';

// The patterns this replaced, kept here only to prove the scan answers the same on short texts.
const FORMER_LINK = /\[([^\]]*)\]\([^)]*\)/g;
const FORMER_IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;

function mismatches(texts: readonly string[]): string[] {
  return texts.filter(
    (text) =>
      unwrapMarkdownLinks(text, '[') !== text.replaceAll(FORMER_LINK, '$1') ||
      unwrapMarkdownLinks(text, '![') !== text.replaceAll(FORMER_IMAGE, '$1'),
  );
}

describe('unwrapMarkdownLinks', () => {
  it.each([
    ['[click here](https://example.test)', '[', 'click here'],
    ['see ![logo](a.png) and [docs](b)', '![', 'see logo and [docs](b)'],
    ['see ![logo](a.png) and [docs](b)', '[', 'see !logo and docs'],
    ['[[a](b)', '[', '[a'],
    ['[a] (b)', '[', '[a] (b)'],
    ['[a](b', '[', '[a](b'],
    ['[a](b)c)', '[', 'ac)'],
    ['[](x)', '[', ''],
  ])('reads %j with opener %s as %j', (text, opener, expected) => {
    expect(unwrapMarkdownLinks(text, opener)).toBe(expected);
  });

  it('answers as the former patterns on every text of up to 7 pieces', () => {
    const texts = allTexts(['[', ']', '(', ')', '!', 'a'], 7);
    expect(texts.length).toBeGreaterThan(330_000);
    expect(mismatches(texts)).toEqual([]);
  });

  it('answers as the former patterns on 40,000 generated texts', () => {
    const alphabet = ['[', ']', '(', ')', '![', '](', 'a', ' ', '\n', '[a](b)', '![a](b)'];
    expect(mismatches(sampleTexts(alphabet, 40_000, 20))).toEqual([]);
  });

  // The former link pattern took 13 seconds on 200,000 "[" and the image pattern 5.8 seconds on
  // 200,000 characters of "![" (measured 2026-11-29).
  it.each([
    ['[', '['.repeat(200_000), '['],
    ['[](', '[]('.repeat(66_667), '['],
    ['![', '!['.repeat(100_000), '!['],
    ['![](', '![]('.repeat(50_000), '!['],
  ])('reads 200,000 characters of %s in under 500 ms', (_name, input, opener) => {
    expect(elapsedMs((text) => unwrapMarkdownLinks(text, opener), input)).toBeLessThan(500);
  });
});
