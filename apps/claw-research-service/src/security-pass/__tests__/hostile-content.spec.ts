import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { parseFeedXml } from '../../common/utilities/feed.utility';
import { parseSitemapXml } from '../../common/utilities/sitemap.utility';
import { genericHttpMappingSchema } from '../../modules/search/schemas/generic-http-mapping.schema';
import { findSecretShapedEntry } from '../../modules/search/utilities/generic-http-secret-shape.utility';
import { genericRows } from '../../modules/search/utilities/generic-http-rows.utility';
import { deepMergeConfig } from '../../modules/search/utilities/deep-merge-config.utility';
import { withoutUnknownCitations } from '../../modules/deep-research/utilities/deep-evidence.utility';
import {
  actorInputError,
  fillActorInput,
} from '../../modules/vendor-read/utilities/actor-input.utility';
import { isSafeUrlPrefix } from '../../modules/vendor-read/utilities/url-prefix.utility';
import { extractVendorItems } from '../../modules/vendor-read/utilities/vendor-items.utility';
import {
  vendorPublicLink,
  vendorQueryOf,
} from '../../modules/vendor-read/utilities/vendor-input.utility';

/**
 * Security pass (rule 69), threat 4: pages, feeds, sitemaps and vendor replies are hostile input. Nothing
 * here may hang, expand, execute or become a link that runs script. Every parser is timed.
 */
const MS_BUDGET = 2_000;

function timed<T>(run: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = run();
  return { value, ms: performance.now() - start };
}

describe('feeds and sitemaps (XML bombs, entities, floods)', () => {
  const LAUGHS = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;"><!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;"><!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;">]><rss version="2.0"><channel><item><title>&lol4;</title><link>https://example.invalid/a</link></item></channel></rss>`;
  const XXE = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss version="2.0"><channel><item><title>&xxe;</title><link>https://example.invalid/a</link></item></channel></rss>`;

  it('does not expand entities (billion laughs, external entity)', () => {
    for (const xml of [LAUGHS, XXE]) {
      const { value, ms } = timed(() => parseFeedXml(xml));
      expect(ms).toBeLessThan(MS_BUDGET);
      expect(JSON.stringify(value)).not.toContain('lollollol');
      expect(JSON.stringify(value)).not.toContain('root:');
    }
  });

  it('survives a flood, deep nesting and unclosed tags in bounded time', () => {
    const hostile = [
      `<rss version="2.0"><channel>${'<item><title>t</title><link>https://example.invalid/x</link></item>'.repeat(60_000)}</channel></rss>`,
      `<rss version="2.0"><channel>${'<item><title>'.repeat(40_000)}</channel></rss>`,
      `<rss version="2.0"><channel>${'<item>'.repeat(5_000)}${'<a>'.repeat(100_000)}</channel></rss>`,
      `<feed xmlns="http://www.w3.org/2005/Atom">${'<entry><link href="'.repeat(30_000)}</feed>`,
      `<rss version="2.0">${'<'.repeat(200_000)}</rss>`,
      `<rss version="2.0"><channel><item><title>${'&amp;'.repeat(500_000)}</title></item></channel></rss>`,
    ];
    for (const xml of hostile) {
      expect(timed(() => parseFeedXml(xml)).ms).toBeLessThan(MS_BUDGET * 3);
    }
  });

  it('sitemaps: same limits, and no entity expansion', () => {
    const hostile = [
      LAUGHS.replace(
        '<rss version="2.0"><channel><item><title>&lol4;</title>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>&lol4;</loc>',
      ).replace(/<link>.*$/u, '</url></urlset>'),
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${'<url><loc>https://example.invalid/p</loc></url>'.repeat(80_000)}</urlset>`,
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${'<url><loc>'.repeat(60_000)}</urlset>`,
      `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${'<sitemap><loc>'.repeat(60_000)}</sitemapindex>`,
    ];
    for (const xml of hostile) {
      const { value, ms } = timed(() => parseSitemapXml(xml));
      expect(ms).toBeLessThan(MS_BUDGET * 3);
      expect(JSON.stringify(value)).not.toContain('lollollol');
    }
  });
});

describe('citations in a report (regex that hangs)', () => {
  const valid = new Set([1, 2, 3]);
  it.each([
    ['open brackets', '['.repeat(200_000)],
    ['digits without a close', `[${'1,'.repeat(100_000)}`],
    ['spaces', `[1${' '.repeat(200_000)}`],
    ['ranges', `${'[1-2 '.repeat(50_000)}`],
    ['dashes', `[1${'–'.repeat(100_000)}`],
  ])('%s', (_name, text) => {
    const { ms } = timed(() => withoutUnknownCitations(text, valid));
    expect(ms).toBeLessThan(MS_BUDGET);
  });

  it('removes a citation to a source that was never numbered, keeps real ones', () => {
    expect(withoutUnknownCitations('a [1] b [99] c [1, 99]', valid)).toBe('a [1] b c [1]');
  });
});

describe('vendor and custom provider replies', () => {
  const spec = {
    itemsPath: 'items',
    fields: {
      title: 'title',
      url: 'link',
      text: 'body',
      author: 'who',
      urlPrefix: 'https://www.reddit.com',
    },
    maxItems: 10,
  };
  const limits = { textMaxChars: 2_000 };

  it('keeps only http(s) links without a login, never script or data links', () => {
    const body = {
      items: [
        { title: 't1', link: 'javascript:alert(1)', body: 'b' },
        { title: 't2', link: 'data:text/html,<script>1</script>', body: 'b' },
        { title: 't3', link: 'file:///etc/passwd', body: 'b' },
        { title: 't4', link: 'https://user:pw@example.invalid/x', body: 'b' },
        { title: 't5', link: '/r/a/comments/1', body: 'b' },
        { title: 't6', link: '//evil.invalid/x', body: 'b' },
        { title: 't7', link: '/\\evil.invalid', body: 'b' },
      ],
    };
    const items = extractVendorItems(body, spec as never, limits) ?? [];
    const links = items.map((item) => item.url).filter((url) => url !== undefined);
    expect(links.every((url) => /^https?:\/\//u.test(url) && !url.includes('@'))).toBe(true);
    expect(links.some((url) => /evil\.invalid/u.test(url))).toBe(false);
    expect(links).toContain('https://www.reddit.com/r/a/comments/1');
  });

  it('a name on the prototype chain is not a field path', () => {
    const body = JSON.parse(
      '{"items":[{"title":"x","link":"https://example.invalid/a"}],"__proto__":{"items":[]}}',
    );
    expect(() =>
      extractVendorItems(body, { ...spec, itemsPath: '__proto__.items' } as never, limits),
    ).not.toThrow();
    expect(
      genericHttpMappingSchema.safeParse({
        version: 1,
        request: { method: 'GET', path: '/s', queryParam: 'q' },
        auth: { in: 'NONE' },
        response: { itemsPath: 'constructor.prototype', fields: { title: 't', url: 'u' } },
        paging: { style: 'NONE', perPage: 5, maxPages: 1 },
      }).success,
    ).toBe(false);
  });

  it('huge and odd text is cut and cleaned in bounded time', () => {
    const big = `${'a\u0000\u0007'.repeat(300_000)}end`;
    const body = {
      items: Array.from({ length: 500 }, () => ({
        title: big,
        link: 'https://example.invalid/a',
        body: big,
        who: big,
      })),
    };
    const { value, ms } = timed(() => extractVendorItems(body, spec as never, limits));
    expect(ms).toBeLessThan(MS_BUDGET * 5);
    for (const item of value ?? []) {
      expect((item.title ?? '').length).toBeLessThanOrEqual(300);
      expect(item.text ?? '').not.toContain('\u0000');
    }
  });

  it('custom provider rows: only http(s) addresses survive, text is cut', () => {
    const mapping = genericHttpMappingSchema.parse({
      version: 1,
      request: { method: 'GET', path: '/s', queryParam: 'q' },
      auth: { in: 'NONE' },
      response: { itemsPath: 'r', fields: { title: 't', url: 'u', snippet: 's' } },
      paging: { style: 'NONE', perPage: 5, maxPages: 1 },
    });
    const rows = genericRows(
      [
        { t: 'a', u: 'javascript:alert(1)', s: 'x' },
        { t: 'b', u: 'data:text/html;base64,AAAA', s: 'x' },
        { t: 'c', u: 'ftp://example.invalid/a', s: 'x' },
        { t: 'd', u: 'https://u:p@example.invalid/a', s: 'x' },
        {
          t: 'e'.repeat(1_000_000),
          u: 'https://example.invalid/ok',
          s: '<script>alert(1)</script>',
        },
      ],
      mapping,
    );
    expect(rows.map((row) => row.url)).toEqual(['https://example.invalid/ok']);
    expect((rows[0]?.title ?? '').length).toBeLessThan(1_000);
  });
});

describe('what an admin can save and what leaves for a vendor', () => {
  it('a fixed link prefix is an origin plus a short plain path, nothing else', () => {
    for (const bad of [
      'https://www.reddit.com/',
      'https://www.reddit.com:8443',
      'https://user@www.reddit.com',
      'https://www.reddit.com?x=1',
      'https://www.reddit.com/a/../b',
      'https://www.reddit.com/%2e%2e/b',
      'https://www.reddit.com/a/b/c/d',
      'http://www.reddit.com',
      'https://www.reddit.com\\@evil.invalid',
      'javascript:alert(1)',
    ]) {
      expect(isSafeUrlPrefix(bad), bad).toBe(false);
    }
    expect(isSafeUrlPrefix('https://www.reddit.com')).toBe(true);
  });

  it('an actor input never holds a login, cookie, token or a placeholder inside text', () => {
    for (const bad of [
      { cookies: [] },
      { nested: { sessionId: '' } },
      { auth: { Token: 'x' } },
      { proxyConfiguration: { useApifyProxy: true, password: 'x' } },
      { startUrls: [{ url: 'https://x.test/{{query}}' }] },
      JSON.parse('{"__proto__":{"polluted":true}}'),
    ]) {
      expect(actorInputError(bad)).not.toBeNull();
    }
    const filled = fillActorInput({ q: '{{query}}', n: '{{limit}}' }, '{{limit}}","admin":"1', 5);
    expect(filled).toEqual({ q: '{{limit}}","admin":"1', n: 5 });
  });

  it('search words that carry an email or a key shape never go to a vendor, and are cut', () => {
    const fake = `sk-${randomBytes(16).toString('hex')}`;
    expect(vendorQueryOf('contact me at someone@example.test about X')).toBeNull();
    expect(vendorQueryOf(`why does ${fake} fail`)).toBeNull();
    expect((vendorQueryOf(`${'word '.repeat(500)}`) ?? '').length).toBeLessThanOrEqual(200);
    expect(vendorQueryOf('100% *?%_ wildcards \u0000 "quoted"')).not.toContain('\u0000');
  });

  it('a link with a login or a one-time grant is not given to a vendor', () => {
    expect(vendorPublicLink('https://x.test/a?token=abc')).toBeNull();
    expect(vendorPublicLink('https://u:p@x.test/a')).toBeNull();
    expect(vendorPublicLink('ftp://x.test/a')).toBeNull();
    expect(vendorPublicLink('https://x.test/a#frag')).toBe('https://x.test/a');
  });

  it('a public config that holds something key-shaped is refused, at any depth', () => {
    const fake = `ghp_${randomBytes(15).toString('hex')}`;
    expect(findSecretShapedEntry({ a: { b: [{ c: fake }] } })).not.toBeNull();
    expect(findSecretShapedEntry({ apiKey: 'x' })).not.toBeNull();
    expect(findSecretShapedEntry({ headers: { Authorization: 'Bearer abc' } })).not.toBeNull();
  });

  it('merging a template with admin overrides cannot pollute prototypes', () => {
    const hostile = JSON.parse(
      '{"__proto__":{"polluted":"yes"},"a":{"__proto__":{"polluted":"yes"}},"constructor":{"prototype":{"polluted":"yes"}}}',
    );
    deepMergeConfig({ a: {} }, hostile);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});
