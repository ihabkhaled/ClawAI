import { feedItemsFromXml } from '../feed-items.utility';
import { readNewsSitemap } from '../news-sitemap.utility';
import { isXmlSafeToRead, xmlNestingDepth } from '../xml-safety.utility';

const BASE = 'https://news.example.com/';

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
<item><title><![CDATA[First &amp; best]]></title><link>https://news.example.com/a</link><pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Relative</title><link>/b</link></item>
<item><title>Script</title><link>javascript:alert(1)</link></item>
<item><title>Creds</title><link>https://user:pw@news.example.com/c</link></item>
<item><title>Dup</title><link>https://news.example.com/a</link></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom one</title>
<link rel="self" href="https://x.example/self"/><link rel="alternate" href="https://news.example.com/atom-1"/><updated>2026-12-16T08:00:00Z</updated></entry></feed>`;

describe('feedItemsFromXml', () => {
  it('reads RSS: decodes the title, resolves relative links, drops non-web and credentialed links and duplicates', () => {
    const parsed = feedItemsFromXml(RSS, BASE, 50);
    expect(parsed?.kind).toBe('rss');
    expect(parsed?.items.map((item) => item.url)).toEqual([
      'https://news.example.com/a',
      'https://news.example.com/b',
    ]);
    expect(parsed?.items[0]?.title).toBe('First & best');
    expect(parsed?.items[0]?.publishedAt).toBe('2026-12-15T10:00:00.000Z');
  });

  it('reads Atom and picks the alternate link, not self', () => {
    const parsed = feedItemsFromXml(ATOM, BASE, 50);
    expect(parsed?.kind).toBe('atom');
    expect(parsed?.items[0]?.url).toBe('https://news.example.com/atom-1');
  });

  it('keeps at most the asked number of items', () => {
    const many = `<rss><channel>${Array.from({ length: 30 }, (_v, i) => `<item><link>https://a.example/${String(i)}</link></item>`).join('')}</channel></rss>`;
    expect(feedItemsFromXml(many, BASE, 7)?.items).toHaveLength(7);
  });

  it('returns null for HTML, JSON and empty bodies (not a feed)', () => {
    expect(feedItemsFromXml('<html><body>hi</body></html>', BASE, 10)).toBeNull();
    expect(feedItemsFromXml('{"a":1}', BASE, 10)).toBeNull();
    expect(feedItemsFromXml('', BASE, 10)).toBeNull();
  });

  it('does not resolve entities: an external entity reference stays inert text', () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss><channel><item><title>&x;</title><link>https://a.example/p</link></item></channel></rss>`;
    const parsed = feedItemsFromXml(xxe, BASE, 10);
    expect(parsed?.items[0]?.title).toBe('&x;');
    expect(JSON.stringify(parsed)).not.toContain('root:');
  });
});

describe('isXmlSafeToRead', () => {
  it('accepts an ordinary feed', () => {
    expect(isXmlSafeToRead(RSS, 1_000_000, 64)).toBe(true);
  });

  it('refuses entity declarations (billion laughs and external entities)', () => {
    const bomb =
      '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><rss><channel/></rss>';
    expect(isXmlSafeToRead(bomb, 1_000_000, 64)).toBe(false);
    expect(isXmlSafeToRead('<!DOCTYPE r [ ]><rss/>', 1_000_000, 64)).toBe(false);
  });

  it('refuses a body longer than the limit', () => {
    expect(isXmlSafeToRead(`<rss>${'a'.repeat(200)}</rss>`, 100, 64)).toBe(false);
  });

  it('refuses nesting deeper than the limit and counts depth correctly', () => {
    const deep = `${'<a>'.repeat(100)}x${'</a>'.repeat(100)}`;
    expect(xmlNestingDepth(deep)).toBe(100);
    expect(isXmlSafeToRead(deep, 1_000_000, 64)).toBe(false);
    expect(xmlNestingDepth('<a><b/><c></c><!-- <d><d><d> --></a>')).toBe(2);
  });
});

describe('readNewsSitemap', () => {
  const NEWS = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
<url><loc>https://news.example.com/n1</loc><news:news><news:publication><news:name>X</news:name></news:publication><news:publication_date>2026-12-16T07:00:00Z</news:publication_date><news:title>Headline one</news:title></news:news></url>
<url><loc>https://news.example.com/n2</loc><news:news><news:title>Headline two</news:title></news:news></url>
</urlset>`;

  it('reads a news sitemap with titles and dates', () => {
    const read = readNewsSitemap(NEWS, BASE, 10);
    expect(read.kind).toBe('news');
    expect(read.kind === 'news' && read.items.map((item) => item.title)).toEqual([
      'Headline one',
      'Headline two',
    ]);
    expect(read.kind === 'news' && read.items[0]?.publishedAt).toBe('2026-12-16T07:00:00.000Z');
  });

  it('reads a plain sitemap newest first and an index as a list of sitemaps', () => {
    const plain = `<urlset><url><loc>https://a.example/old</loc><lastmod>2026-01-01</lastmod></url><url><loc>https://a.example/new</loc><lastmod>2026-12-01</lastmod></url></urlset>`;
    const read = readNewsSitemap(plain, BASE, 10);
    expect(read.kind === 'urlset' && read.items.map((item) => item.url)).toEqual([
      'https://a.example/new',
      'https://a.example/old',
    ]);
    const index = readNewsSitemap(
      '<sitemapindex><sitemap><loc>https://a.example/s1.xml</loc></sitemap></sitemapindex>',
      BASE,
      10,
    );
    expect(index).toEqual({ kind: 'index', sitemaps: ['https://a.example/s1.xml'] });
  });

  it('says none for anything else', () => {
    expect(readNewsSitemap('<html/>', BASE, 10)).toEqual({ kind: 'none' });
  });
});
