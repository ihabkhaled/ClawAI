import {
  activityPubItems,
  atprotoItems,
  discourseItems,
  jsonLdItems,
  nodeinfoSchemaUrl,
  nodeinfoSoftware,
  wordpressItems,
} from '../json-readers.utility';
import { completeObjectsOfArray } from '../partial-json.utility';
import { readPageSignals } from '../page-signals.utility';

const BASE = 'https://blog.example.org/';

describe('wordpressItems', () => {
  const posts = [
    {
      link: 'https://blog.example.org/p1',
      title: { rendered: 'Hello &amp; <b>welcome</b>' },
      date_gmt: '2026-12-10T09:00:00',
      excerpt: { rendered: '<p>Short text</p>' },
    },
    { link: 'javascript:alert(1)', title: { rendered: 'bad' } },
    { title: { rendered: 'no link' } },
    'not an object',
  ];

  it('reads posts, strips markup from text and drops items without a safe link', () => {
    const items = wordpressItems(JSON.stringify(posts), BASE, 10);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe('Hello &amp; welcome');
    expect(items[0]?.summary).toBe('Short text');
  });

  it('keeps the complete posts of a body cut at the fetch limit', () => {
    const body = JSON.stringify(
      Array.from({ length: 10 }, (_v, i) => ({
        link: `https://blog.example.org/p${String(i)}`,
        title: { rendered: `T${String(i)}` },
      })),
      null,
      2,
    );
    const cut = body.slice(0, Math.floor(body.length * 0.55));
    const items = wordpressItems(cut, BASE, 10);
    expect(items.length).toBeGreaterThan(2);
    expect(items.length).toBeLessThan(10);
    expect(items.every((item) => item.url.startsWith('https://blog.example.org/p'))).toBe(true);
  });

  it('returns nothing for an HTML error page', () => {
    expect(wordpressItems('<html>404</html>', BASE, 10)).toEqual([]);
  });
});

describe('discourseItems', () => {
  it('builds topic links from slug and id, from a whole body', () => {
    const body = JSON.stringify({
      topic_list: {
        topics: [
          { id: 12, slug: 'how-to', title: 'How to', last_posted_at: '2026-12-15T10:00:00.000Z' },
          { id: 'x', slug: 'bad' },
        ],
      },
    });
    const items = discourseItems(body, 'https://forum.example.org', 10);
    expect(items.map((item) => item.url)).toEqual(['https://forum.example.org/t/how-to/12']);
  });

  it('keeps the topics that are complete in a cut body, and encodes a hostile slug', () => {
    const topics = Array.from({ length: 30 }, (_v, i) => ({
      id: i + 1,
      slug: i === 0 ? '../../etc?x=1' : `t${String(i)}`,
      title: `Topic ${String(i)}`,
    }));
    const body = JSON.stringify({ topic_list: { topics } }, null, 2);
    const items = discourseItems(body.slice(0, 1500), 'https://forum.example.org', 100);
    expect(items.length).toBeGreaterThan(1);
    expect(items[0]?.url).toBe('https://forum.example.org/t/..%2F..%2Fetc%3Fx%3D1/1');
    expect(items.every((item) => new URL(item.url).origin === 'https://forum.example.org')).toBe(
      true,
    );
  });
});

describe('completeObjectsOfArray', () => {
  it('ignores braces and quotes inside strings and escapes', () => {
    const text = '{"rows":[{"a":"} { \\" ]"},{"b":2},{"c":';
    expect(completeObjectsOfArray(text, 'rows', 10)).toEqual([{ a: '} { " ]' }, { b: 2 }]);
  });

  it('returns nothing when the key is missing and respects the maximum', () => {
    expect(completeObjectsOfArray('{"x":[{"a":1}]}', 'rows', 10)).toEqual([]);
    expect(completeObjectsOfArray('{"rows":[{"a":1},{"a":2},{"a":3}]}', 'rows', 2)).toHaveLength(2);
  });

  it('survives a hostile deeply nested body without recursion', () => {
    const hostile = `{"rows":[${'{"a":'.repeat(50_000)}`;
    expect(completeObjectsOfArray(hostile, 'rows', 10)).toEqual([]);
  });
});

describe('jsonLdItems', () => {
  it('finds articles alone, in a graph and in an item list, and ignores other types', () => {
    const blocks = [
      {
        '@type': 'NewsArticle',
        headline: 'One',
        url: 'https://news.example.com/1',
        datePublished: '2026-12-01T00:00:00Z',
      },
      {
        '@graph': [
          {
            '@type': ['Article'],
            name: 'Two',
            mainEntityOfPage: { '@id': 'https://news.example.com/2' },
          },
          { '@type': 'Person', url: 'https://news.example.com/me' },
        ],
      },
      {
        '@type': 'ItemList',
        itemListElement: [
          {
            '@type': 'ListItem',
            item: { '@type': 'BlogPosting', url: 'https://news.example.com/3', headline: 'Three' },
          },
        ],
      },
    ];
    const items = jsonLdItems(blocks, 'https://news.example.com/', 10);
    expect(items.map((item) => item.url)).toEqual([
      'https://news.example.com/1',
      'https://news.example.com/2',
      'https://news.example.com/3',
    ]);
  });

  it('stops walking a cyclic or enormous structure', () => {
    const cyclic: Record<string, unknown> = { '@type': 'ItemList' };
    cyclic['itemListElement'] = [cyclic, cyclic];
    expect(() => jsonLdItems([cyclic], 'https://a.example/', 10)).not.toThrow();
  });
});

describe('fediverse readers', () => {
  it('reads nodeinfo discovery and software name', () => {
    const discovery = JSON.stringify({
      links: [
        {
          rel: 'http://nodeinfo.diaspora.software/ns/schema/2.0',
          href: 'https://m.example/nodeinfo/2.0',
        },
      ],
    });
    expect(nodeinfoSchemaUrl(discovery, 'http://nodeinfo.diaspora.software/ns/schema/')).toBe(
      'https://m.example/nodeinfo/2.0',
    );
    expect(nodeinfoSoftware('{"software":{"name":"Mastodon"}}')).toBe('mastodon');
    expect(nodeinfoSchemaUrl('nope', 'x')).toBeNull();
    expect(nodeinfoSoftware('[]')).toBeNull();
  });

  it('reads public timeline statuses as links with cleaned text', () => {
    const body = JSON.stringify([
      {
        url: 'https://m.example/@a/1',
        content: '<p>Hello <a href="x">world</a></p>',
        created_at: '2026-12-16T00:00:00.000Z',
      },
      { url: 'ftp://m.example/x' },
    ]);
    const items = activityPubItems(body, 'https://m.example', 10);
    expect(items).toHaveLength(1);
    expect(items[0]?.summary).toBe('Hello world');
  });

  it('reads Bluesky posts as public bsky.app links and refuses a malformed record key', () => {
    const body = JSON.stringify({
      feed: [
        {
          post: {
            uri: 'at://did:plc:abc/app.bsky.feed.post/3kabcdefghij2',
            author: { handle: 'news.example.com' },
            record: { text: 'Hi', createdAt: '2026-12-16T00:00:00.000Z' },
          },
        },
        { post: { uri: 'at://did/app.bsky.feed.post/../x', author: { handle: 'a.b' } } },
      ],
    });
    const items = atprotoItems(body, 10);
    expect(items.map((item) => item.url)).toEqual([
      'https://bsky.app/profile/news.example.com/post/3kabcdefghij2',
    ]);
  });
});

describe('readPageSignals', () => {
  it('finds the WordPress API link, generator tags and the oEmbed endpoint', () => {
    const html = `<html><head><meta name="generator" content="Discourse 3.2"><link rel="https://api.w.org/" href="https://blog.example.org/wp-json/"><link rel="alternate" type="application/json+oembed" href="/oembed?url=x"></head></html>`;
    expect(readPageSignals(html, BASE)).toEqual({
      wordpress: true,
      discourse: true,
      oembedUrl: 'https://blog.example.org/oembed?url=x',
    });
  });

  it('finds nothing on a plain page and ignores a hostile oEmbed address', () => {
    expect(readPageSignals('<html><head><title>x</title></head></html>', BASE)).toEqual({
      wordpress: false,
      discourse: false,
      oembedUrl: null,
    });
    const bad = '<link rel="alternate" type="application/json+oembed" href="javascript:alert(1)">';
    expect(readPageSignals(bad, BASE).oembedUrl).toBeNull();
  });
});
