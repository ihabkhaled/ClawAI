import { describe, expect, it } from 'vitest';

import { elementBlocks, openTags, removeBlocks, stripTags } from '../html-scan.utility';

// Parity with the patterns these scans replaced, on thousands of small random pages (small enough
// that the old quadratic patterns finish instantly).
const PIECES = [
  '<',
  '>',
  '/',
  ' ',
  'a',
  '"',
  '<>',
  '<p>',
  '</p>',
  '<script>',
  '<script ',
  '</script>',
  '<scripts>',
  '<style x>',
  '</style>',
  '<meta ',
  '<SCRIPT>',
  '</Script>',
  'text',
];

function randomPages(count: number): string[] {
  let seed = 7;
  const next = (bound: number): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % bound;
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: next(24) }, () => PIECES.at(next(PIECES.length)) ?? '').join(''),
  );
}

const PAGES = randomPages(4000);
const CLOSERS = new Map([
  ['script', /<\/script>/gi],
  ['style', /<\/style>/gi],
]);

describe('forward-only HTML scans match the patterns they replaced', () => {
  it('strips tags like /<\\/?[^>]+>/g', () => {
    for (const page of PAGES) {
      expect(stripTags(page, ' ')).toBe(page.replaceAll(/<\/?[^>]+>/g, ' '));
    }
  });

  it('finds opening tags like /<meta\\b[^>]*>/gi', () => {
    for (const page of PAGES) {
      expect(openTags(page, /<(meta|p|script)\b/gi).map((found) => found.tag)).toEqual(
        page.match(/<(meta|p|script)\b[^>]*>/gi) ?? [],
      );
    }
  });

  it('removes blocks like /<(script|style)\\b[^>]*>[\\s\\S]*?<\\/\\1>/gi', () => {
    for (const page of PAGES) {
      expect(removeBlocks(page, /<(script|style)\b/gi, CLOSERS, ' ')).toBe(
        page.replaceAll(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' '),
      );
    }
  });

  it('reads each element body like the lazy-body pattern', () => {
    for (const page of PAGES) {
      expect(elementBlocks(page, /<(script)\b/gi, CLOSERS).map((block) => block.inner)).toEqual(
        [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]),
      );
    }
  });

  it('stops at the limit', () => {
    const page = '<script>1</script><script>2</script><script>3</script>';
    expect(elementBlocks(page, /<(script)\b/gi, CLOSERS, 2).map((block) => block.inner)).toEqual([
      '1',
      '2',
    ]);
  });
});
