import { describe, expect, it } from 'vitest';

import { duckDuckGoResults } from '../duckduckgo-html.utility';

// The single pattern the scans replaced. Cubic on big pages, instant on these small ones.
const OLD_PATTERN =
  /<a[^>]*class="result__a"[^>]*href="(?<url>[^"]+)"[^>]*>(?<title>[\s\S]*?)<\/a>[\s\S]*?<a[^>]*class="result__snippet"[^>]*>(?<snippet>[\s\S]*?)<\/a>/gi;

const PIECES = [
  '<a class="result__a" href="https://a.example/1">',
  '<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=x">',
  '<A CLASS="RESULT__A" HREF="u">',
  '<a class="result__a" href="">',
  '<a class="result__a" href="a" href="b">',
  '<a href="x" class="result__a">',
  '<a class="result__a" ',
  '<abbr class="result__a" href="z">',
  'href="',
  'class="result__a"',
  '"',
  '>',
  '<a ',
  '<a',
  '<a class="result__snippet" href="s">',
  '<a class="result__snippet">',
  '<a class="result__snippet">',
  '<a CLASS="result__snippet" x>',
  'class="result__snippet"',
  '</a>',
  '</a>',
  '</a>',
  '</A>',
  '</a',
  'Title',
  '<b>',
  '</b>',
  ' ',
  '\n',
  '<div class="result">',
  '</div>',
];

function randomPages(count: number): string[] {
  let seed = 11;
  // The high bits: the low bits of this generator repeat every few steps.
  const next = (bound: number): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * bound);
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: next(30) }, () => PIECES.at(next(PIECES.length)) ?? '').join(''),
  );
}

const oldResults = (html: string): Array<{ url: string; title: string; snippet: string }> =>
  [...html.matchAll(OLD_PATTERN)].map((match) => ({
    url: match.groups?.['url'] ?? '',
    title: match.groups?.['title'] ?? '',
    snippet: match.groups?.['snippet'] ?? '',
  }));

describe('duckDuckGoResults reads exactly what the old pattern read', () => {
  const pages = randomPages(20_000);

  it('on 20,000 random pages of result, snippet and broken pieces', () => {
    let withResults = 0;
    for (const page of pages) {
      const expected = oldResults(page);
      withResults += expected.length > 0 ? 1 : 0;
      expect([...duckDuckGoResults(page)]).toEqual(expected);
    }
    // The pages must exercise matches, not only misses.
    expect(withResults).toBeGreaterThan(2000);
  });

  it('on a real page shape: title, url and snippet of each result, in order', () => {
    const page = `
      <div class="result"><h2><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2F">A <b>one</b></a></h2>
      <a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2F">Snippet <b>A</b></a></div>
      <div class="result"><h2><a rel="nofollow" class="result__a" href="https://b.example/">B</a></h2>
      <a class="result__snippet" href="https://b.example/">Snippet B</a></div>`;

    expect([...duckDuckGoResults(page)]).toEqual([
      {
        url: '//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2F',
        title: 'A <b>one</b>',
        snippet: 'Snippet <b>A</b>',
      },
      { url: 'https://b.example/', title: 'B', snippet: 'Snippet B' },
    ]);
  });

  it('a quoted href may hold a ">", as in the old pattern', () => {
    const page = '<a class="result__a" href="a>b">T</a><a class="result__snippet">S</a>';
    expect([...duckDuckGoResults(page)]).toEqual([{ url: 'a>b', title: 'T', snippet: 'S' }]);
    expect(oldResults(page)).toEqual([{ url: 'a>b', title: 'T', snippet: 'S' }]);
  });
});

// Old pattern at 200,000 characters: 4.2 s for "<a " and about 26 minutes for links with no
// snippet (measured 52 s at 64,000 characters, cubic). Each must now take under 500 ms.
describe('duckDuckGoResults on hostile pages', () => {
  const repeated = (piece: string, size = 200_000): string =>
    piece.repeat(Math.ceil(size / piece.length));

  it.each([
    ['unfinished anchors', repeated('<a ')],
    ['result links with no snippet', repeated('<a class="result__a" href="x">t</a>')],
    ['result links that never close', repeated('<a class="result__a" href="x">t')],
    ['links whose href never closes', `<a class="result__a" href="${repeated('x>')}`],
    ['links whose hrefs run past their tags', repeated('<a class="result__a" href="a>b')],
    [
      'snippets that never close',
      `${repeated('<a class="result__a" href="x">t</a><a class="result__snippet">s')}`,
    ],
    ['one tag holding every anchor', `${repeated('<a class="result__a" href="x" ')}>`],
    ['snippet anchors only', repeated('<a class="result__snippet">s</a>')],
  ])('%s: 200 KB in under 500 ms', (_name, page) => {
    const started = performance.now();
    [...duckDuckGoResults(page)].slice(0, 1);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('a long page of good results is read in one pass', () => {
    const page = repeated(
      '<a class="result__a" href="https://a.example/">A</a><a class="result__snippet">S</a>',
    );
    const started = performance.now();
    const results = [...duckDuckGoResults(page)];
    expect(performance.now() - started).toBeLessThan(500);
    expect(results.length).toBeGreaterThan(2000);
  });
});
