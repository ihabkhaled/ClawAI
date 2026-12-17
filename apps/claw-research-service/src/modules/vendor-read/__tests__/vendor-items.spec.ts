import { platformReadConfigSchema } from '../schemas/vendor-read-config.schema';
import { cleanVendorUrl, extractVendorItems } from '../utilities/vendor-items.utility';

const SPEC = {
  itemsPath: 'posts',
  fields: { url: 'url', title: 'title', text: 'text', author: 'author', publishedAt: 'date' },
  maxItems: 3,
};
const LIMITS = { textMaxChars: 50 };

describe('extractVendorItems (a vendor reply is hostile text)', () => {
  it('keeps only the named fields, cut to a size, without control characters', () => {
    const items = extractVendorItems(
      {
        posts: [
          {
            url: 'https://a.example/1',
            title: 'T\u0000itle',
            text: 'x'.repeat(500),
            author: { username: 'someone' },
            date: 1_765_000_000,
            extra: 'ignored',
            __proto__: { polluted: true },
          },
        ],
      },
      SPEC,
      LIMITS,
    );
    expect(items).toHaveLength(1);
    expect(items?.[0]?.title).toBe('Title');
    expect(items?.[0]?.text).toHaveLength(50);
    expect(items?.[0]?.author).toBe('someone');
    expect(items?.[0]?.publishedAt).toMatch(/^2025-/u);
    expect(JSON.stringify(items)).not.toContain('ignored');
  });

  it('never keeps a link that is not http(s) or carries a login, and never follows one', () => {
    expect(cleanVendorUrl('javascript:alert(1)')).toBeUndefined();
    expect(cleanVendorUrl('https://u:p@a.example/')).toBeUndefined();
    expect(cleanVendorUrl('data:text/html,<b>x</b>')).toBeUndefined();
    expect(cleanVendorUrl(`https://a.example/${'x'.repeat(3000)}`)).toBeUndefined();
    const items = extractVendorItems(
      { posts: [{ url: 'ftp://a.example/v.mp4', text: 'media link only' }] },
      SPEC,
      LIMITS,
    );
    expect(items?.[0]?.url).toBeUndefined();
  });

  it('completes only a path-only link, and only with a safe fixed prefix', () => {
    const spec = {
      itemsPath: 'results',
      fields: { url: 'permalink', urlPrefix: 'https://www.reddit.com' },
      maxItems: 5,
    };
    const items = extractVendorItems(
      {
        results: [
          { permalink: '/r/x/comments/1/t/' },
          { permalink: '//evil.example/x' },
          { permalink: '/\\evil.example' },
          { permalink: 'https://other.example/a' },
        ],
      },
      spec,
      LIMITS,
    );
    expect(items?.map((i) => i.url)).toEqual([
      'https://www.reddit.com/r/x/comments/1/t/',
      'https://other.example/a',
    ]);
    expect(
      platformReadConfigSchema.safeParse({
        platform: 'REDDIT',
        what: 'REDDIT_SEARCH',
        fields: { url: 'u', urlPrefix: 'https://user:pw@evil.example' },
      }).success,
    ).toBe(false);
  });

  it('stops at the item limit and skips items with neither link nor text', () => {
    const posts = [
      { nothing: 1 },
      ...Array.from({ length: 50 }, (_, i) => ({ url: `https://a.example/${String(i)}` })),
    ];
    expect(extractVendorItems({ posts }, SPEC, LIMITS)).toHaveLength(3);
  });

  it('reads one object as one item and a list of text parts as one text', () => {
    const one = extractVendorItems(
      { t: 'hello' },
      { itemsPath: '', fields: { text: 't' }, maxItems: 1 },
      LIMITS,
    );
    expect(one?.[0]?.text).toBe('hello');
    const parts = extractVendorItems(
      { segments: [{ text: 'a' }, { text: 'b' }, 7] },
      { itemsPath: '', fields: { text: 'segments' }, maxItems: 1 },
      LIMITS,
    );
    expect(parts?.[0]?.text).toBe('a\nb');
  });

  it('gives null when the list is missing, and cannot reach the prototype chain', () => {
    expect(extractVendorItems({ other: [] }, SPEC, LIMITS)).toBeNull();
    expect(extractVendorItems('text', SPEC, LIMITS)).toBeNull();
    expect(
      extractVendorItems(
        { posts: [{ url: 'https://a.example/' }] },
        { ...SPEC, itemsPath: '__proto__' },
        LIMITS,
      ),
    ).toBeNull();
  });
});
