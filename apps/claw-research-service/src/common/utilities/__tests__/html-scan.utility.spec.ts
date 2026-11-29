import { describe, expect, it } from 'vitest';

import { extractHtml } from '../html-extract.utility';
import { elementBlocks, openTags, removeBlocks, stripTags } from '../html-scan.utility';
import { parseSitemapXml } from '../sitemap.utility';

// Parity with reference patterns on thousands of small random pages (small enough that the
// reference patterns, quadratic on big pages, finish instantly). An end tag is read as a browser
// reads it: `</name`, then a space, `/` or `>`, then anything up to the next `>`.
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
  '</script >',
  '</script x>',
  '</script/>',
  '</SCRIPT\t>',
  '</script',
  '</script\r\n>',
  '</script >',
  '\r\n',
  'é😀',
  '<p ',
  '</p x>',
  '</scripts>',
  '<scripts>',
  '<style x>',
  '</style>',
  '</style x>',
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
  ['script', /<\/script(?=[\t\n\f\r />])/gi],
  ['style', /<\/style(?=[\t\n\f\r />])/gi],
]);
const REMOVED_BLOCK_REFERENCE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1(?=[\t\n\f\r />])[^>]*>/gi;
const SCRIPT_BODY_REFERENCE = /<script\b[^>]*>([\s\S]*?)<\/script(?=[\t\n\f\r />])[^>]*>/gi;

const scriptBodies = (page: string): string[] =>
  elementBlocks(page, /<(script)\b/gi, CLOSERS).map((block) => block.inner);

describe('forward-only HTML scans match the reference patterns', () => {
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

  it('removes whole elements, end tags with spaces or attributes included', () => {
    for (const page of PAGES) {
      expect(removeBlocks(page, /<(script|style)\b/gi, CLOSERS, ' ')).toBe(
        page.replaceAll(REMOVED_BLOCK_REFERENCE, ' '),
      );
    }
  });

  it('reads each element body like the lazy-body reference', () => {
    for (const page of PAGES) {
      expect(scriptBodies(page)).toEqual(
        [...page.matchAll(SCRIPT_BODY_REFERENCE)].map((match) => match[1]),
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

describe('end tags as a browser reads them', () => {
  it.each([
    ['a plain end tag', '<script>x</script>', ['x']],
    ['a space before the >', '<script>x</script >', ['x']],
    ['an attribute', '<script>x</script foo="bar">', ['x']],
    ['a tab and a newline', '<script>x</script\t\n bar>', ['x']],
    ['a slash', '<script>x</script/>', ['x']],
    ['upper case', '<script>x</SCRIPT >', ['x']],
    ['a longer name, which is another tag', '<script>x</scripts>y</script>', ['x</scripts>y']],
    ['a no-break space, which does not end a tag name', '<script>x</script\u00a0>', []],
    ['an end tag that never reaches >', '<script>x</script', []],
    ['an end tag whose > never comes', '<script>x</script and more', []],
  ])('%s', (_name, page, bodies) => {
    expect(scriptBodies(page)).toEqual(bodies);
  });

  it('a script closed by "</script >" is removed from the page text', () => {
    expect(extractHtml('<p>a</p><script>x</script ><p>b</p>').text).toBe('a b');
  });

  it('a sitemap entry written "<loc >…</loc >" is read', () => {
    const result = parseSitemapXml(
      '<urlset><url><loc >https://a.example/</loc ></url><url><loc>https://b.example/</loc></url></urlset>',
    );

    expect(result.kind === 'urlset' ? result.entries.map((entry) => entry.loc) : []).toEqual([
      'https://a.example/',
      'https://b.example/',
    ]);
  });

  it.each([
    ['end tags that never reach >', `<script>${'</script '.repeat(25_000)}`],
    ['tab-ended end tags that never reach >', `<script>${'</script\t'.repeat(25_000)}`],
    ['slash-ended end tags that never reach >', `<script>${'</script/'.repeat(25_000)}`],
    ['newline-ended end tags that never reach >', `<script>${'</script\n'.repeat(25_000)}`],
    ['one 200,000-character token after an opener', `<script${'x'.repeat(200_000)}`],
    ['end tags that run on to one far >', `<p>${'</p x'.repeat(40_000)}>`],
    ['end tags that never start', `<script>${'</script<'.repeat(25_000)}`],
    ['paragraphs whose end tags run on', `${'<p></p '.repeat(30_000)}`],
  ])('%s cost one pass (200 KB in under 500 ms)', (_name, page) => {
    const started = performance.now();
    removeBlocks(
      page,
      /<(script|p)\b/gi,
      new Map([...CLOSERS, ['p', /<\/p(?=[\t\n\f\r />])/gi]]),
      ' ',
    );
    expect(page.length).toBeGreaterThan(200_000);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
