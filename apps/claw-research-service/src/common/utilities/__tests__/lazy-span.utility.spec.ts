import { describe, expect, it } from 'vitest';

import { lazySpans } from '../lazy-span.utility';

// The Bing RSS fallback's old lazy patterns, run on small random feeds (instant at this size).
const PIECES = [
  '<item>',
  '<item ',
  '<items>',
  '<ITEM>',
  '</item>',
  '</ITEM>',
  '</item >',
  '<title>',
  '<title x>',
  '</title>',
  '</TITLE>',
  '<',
  '>',
  '/',
  'x',
  ' ',
];

function randomFeeds(count: number): string[] {
  let seed = 3;
  // The high bits: the low bits of this generator repeat every few steps.
  const next = (bound: number): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * bound);
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: next(20) }, () => PIECES.at(next(PIECES.length)) ?? '').join(''),
  );
}

const FEEDS = randomFeeds(5000);
const spansOf = (text: string, open: RegExp, close: RegExp): string[] =>
  [...lazySpans(text, open, close)].map((span) => text.slice(span.start, span.end));

describe('lazySpans finds what the lazy pattern found', () => {
  it('every item, like /<item\\b[\\s\\S]*?<\\/item>/gi', () => {
    let withItems = 0;
    for (const feed of FEEDS) {
      const expected = feed.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
      withItems += expected.length > 0 ? 1 : 0;
      expect(spansOf(feed, /<item\b/gi, /<\/item>/gi)).toEqual(expected);
    }
    expect(withItems).toBeGreaterThan(500);
  });

  it('the first title body, like /<title>([\\s\\S]*?)<\\/title>/i', () => {
    let withTitles = 0;
    for (const feed of FEEDS) {
      const first = lazySpans(feed, /<title>/gi, /<\/title>/gi).next();
      const body =
        first.done === true ? null : feed.slice(first.value.bodyStart, first.value.bodyEnd);
      const expected = /<title>([\s\S]*?)<\/title>/i.exec(feed)?.[1] ?? null;
      withTitles += expected === null ? 0 : 1;
      expect(body).toBe(expected);
    }
    expect(withTitles).toBeGreaterThan(500);
  });

  it('reports where the open and close parts start and end', () => {
    expect([...lazySpans('a<item>b</item>', /<item\b/gi, /<\/item>/gi)]).toEqual([
      { start: 1, bodyStart: 6, bodyEnd: 8, end: 15 },
    ]);
  });
});

// The old patterns at 200,000 characters: 1.2 s for unclosed items, 0.85 s for unclosed titles.
describe('lazySpans on hostile input', () => {
  it.each([
    ['unclosed items', '<item>', /<item\b/gi, /<\/item>/gi],
    ['unclosed titles', '<title>', /<title>/gi, /<\/title>/gi],
  ])('%s: 200 KB in under 500 ms', (_name, piece, open, close) => {
    const text = piece.repeat(Math.ceil(200_000 / piece.length));
    const started = performance.now();
    expect([...lazySpans(text, open, close)]).toEqual([]);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
