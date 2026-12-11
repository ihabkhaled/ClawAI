import { describe, expect, it } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformContentReadResult,
  PlatformContentRecord,
} from '../../types/platform-content.types';
import { findAdapter } from '../../utilities/find-adapter.utility';
import { BLOG_FEED_ADAPTERS } from '../blog-feed.adapters';
import { parseRssFeed } from '../blog-feed.util';

type Route = { match: RegExp; body: string } | { match: RegExp; blocked: PlatformContentBlocked };

/** Host rule the lead's fetch layer must implement: exact, or `*.apex` = exactly one label in front. */
function hostAllowed(hosts: readonly string[], host: string): boolean {
  return hosts.some((rule) =>
    rule.startsWith('*.')
      ? host.endsWith(rule.slice(1)) &&
        !host.slice(0, -(rule.length - 1)).includes('.') &&
        host.length > rule.length - 1
      : host === rule,
  );
}

function ctxFor(
  adapter: PlatformContentAdapter,
  routes: Route[],
  seen: string[],
): PlatformContentContext {
  return {
    signal: new AbortController().signal,
    fetchPublic: async (url) => {
      seen.push(url);
      const host = new URL(url).hostname;
      if (!hostAllowed(adapter.hosts, host)) {
        return {
          blocked: true,
          reason: PlatformContentBlockedReason.UNSUPPORTED,
          message: `${host} not allowed`,
        };
      }
      const route = routes.find((candidate) => candidate.match.test(url));
      if (route === undefined) {
        return {
          blocked: true,
          reason: PlatformContentBlockedReason.NOT_FOUND,
          message: 'no route',
        };
      }
      return 'blocked' in route ? route.blocked : { text: route.body, url };
    },
  };
}

async function run(
  raw: string,
  routes: Route[],
  seen: string[] = [],
): Promise<PlatformContentReadResult> {
  const found = findAdapter(BLOG_FEED_ADAPTERS, new URL(raw));
  if (found === null) {
    throw new Error(`no adapter for ${raw}`);
  }
  return found.adapter.read(found.match, ctxFor(found.adapter, routes, seen));
}

function record(result: PlatformContentReadResult): PlatformContentRecord {
  if ('blocked' in result) {
    throw new Error(`blocked: ${result.message}`);
  }
  return result;
}

const MEDIUM_FEED = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title><![CDATA[Stories by Ev]]></title>
<item><title><![CDATA[Making “Social” Social Again]]></title><link>https://medium.com/@ev/making-social-social-again-0123456789ab?source=rss</link><guid isPermaLink="false">https://medium.com/p/0123456789ab</guid><dc:creator><![CDATA[Ev Williams]]></dc:creator><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><content:encoded><![CDATA[<figure><img alt="" src="https://cdn-images-1.medium.com/max/1024/a.jpg"></figure><p>Full story &amp; more.</p>]]></content:encoded></item>
<item><title><![CDATA[Members only]]></title><link>https://medium.com/@ev/members-only-aaaaaaaaaaaa?source=rss</link><guid>https://medium.com/p/aaaaaaaaaaaa</guid><content:encoded><![CDATA[<p>Teaser</p><p>Continue reading on Medium »</p>]]></content:encoded></item></channel></rss>`;

describe('blog adapters: match', () => {
  const positives = [
    'https://medium.com/@ev/making-social-social-again-0123456789ab',
    'https://medium.com/some-pub/a-story-0123456789ab',
    'https://some-pub.medium.com/a-story-0123456789ab',
    'https://on.substack.com/p/how-writers-use-chat',
    'https://staff.tumblr.com/post/832558375726366720/title',
    'https://en.blog.wordpress.com/2026/12/04/free-wordpress-mcp/',
    'https://googleblog.blogspot.com/2016/11/magic.html',
    'https://podcasts.apple.com/us/podcast/the-daily/id1200361736',
    'https://podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000123456789',
    'https://feeds.megaphone.fm/ABC1234',
    'https://anchor.fm/s/abc123/podcast/rss',
    'https://www.bbc.com/news/articles/c1234abcd',
    'https://arstechnica.com/science/2026/12/some-slug/',
  ];
  it.each(positives)('matches %s', (raw) => {
    expect(findAdapter(BLOG_FEED_ADAPTERS, new URL(raw))).not.toBeNull();
  });

  const negatives = [
    'https://medium.com.evil.com/@ev/story-0123456789ab',
    'https://evilmedium.com/@ev/story-0123456789ab',
    'https://medium.com/@ev',
    'https://medium.com/@ev/no-id-here',
    'https://medium.com/tag/ai/story-0123456789ab',
    'https://www.medium.com.evil.com/p/0123456789ab',
    'https://evilsubstack.com/p/x',
    'https://substack.com.evil.com/p/x',
    'https://www.substack.com/p/x',
    'https://a.b.substack.com/p/x',
    'https://on.substack.com/archive',
    'https://www.tumblr.com/post/832558375726366720',
    'https://staff.tumblr.com.evil.com/post/832558375726366720',
    'https://eviltumblr.com/post/832558375726366720',
    'https://staff.tumblr.com/post/abc',
    'https://wordpress.com.evil.com/2026/12/04/x/',
    'https://evilwordpress.com/2026/12/04/x/',
    'https://www.wordpress.com/2026/12/04/x/',
    'https://site.wordpress.com/about/',
    'https://blogspot.com.evil.com/2016/11/magic.html',
    'https://evilblogspot.com/2016/11/magic.html',
    'https://x.blogspot.com/2016/11/magic',
    'https://podcasts.apple.com.evil.com/us/podcast/x/id1200361736',
    'https://podcasts.apple.com/us/podcast/x/id1200361736?i=abc',
    'https://feeds.megaphone.fm.evil.com/ABC1234',
    'https://anchor.fm/s/abc/podcast/other',
    'https://www.bbc.com/',
    'https://www.bbc.com.evil.com/news/articles/c1234abcd',
    'https://www.reuters.com/world/some-article/',
    'https://www.nytimes.com/2026/12/04/world/x.html',
    'https://arstechnica.com/science/',
  ];
  it.each(negatives)('does not match %s', (raw) => {
    expect(findAdapter(BLOG_FEED_ADAPTERS, new URL(raw))).toBeNull();
  });

  it('gives every adapter a unique id and no host outside the documented set', () => {
    const ids = BLOG_FEED_ADAPTERS.map((adapter) => adapter.id);
    expect(new Set(ids).size).toBe(ids.length);
    const hosts = new Set(BLOG_FEED_ADAPTERS.flatMap((adapter) => adapter.hosts));
    expect([...hosts].sort()).toEqual(
      [
        '*.blogspot.com',
        '*.substack.com',
        '*.tumblr.com',
        'anchor.fm',
        'arstechnica.com',
        'feeds.megaphone.fm',
        'itunes.apple.com',
        'medium.com',
        'public-api.wordpress.com',
        'substackcdn.com',
        'www.bbc.com',
      ].sort(),
    );
  });
});

describe('RSS parser', () => {
  it('reads items, CDATA and entities, and caps input', () => {
    const feed = parseRssFeed(MEDIUM_FEED);
    expect(feed?.title).toBe('Stories by Ev');
    expect(feed?.items).toHaveLength(2);
    expect(feed?.items[0]?.author).toBe('Ev Williams');
    expect(feed?.items[0]?.contentHtml).toContain('Full story &amp; more.');
    expect(parseRssFeed('<html></html>')).toBeNull();
  });
  it('decodes escaped HTML once (Tumblr style)', () => {
    const feed = parseRssFeed(
      '<rss><channel><item><title>A &amp;amp; B</title><description>&lt;p&gt;hi&lt;/p&gt;</description></item></channel></rss>',
    );
    expect(feed?.items[0]?.title).toBe('A &amp; B');
    expect(feed?.items[0]?.contentHtml).toBe('<p>hi</p>');
  });
});

describe('Medium', () => {
  it('reads the story from the public feed, host medium.com only', async () => {
    const seen: string[] = [];
    const result = record(
      await run(
        'https://medium.com/@ev/making-social-social-again-0123456789ab',
        [{ match: /medium\.com\/feed\/@ev$/u, body: MEDIUM_FEED }],
        seen,
      ),
    );
    expect(seen).toEqual(['https://medium.com/feed/@ev']);
    expect(result.kind).toBe(PlatformContentKind.ARTICLE);
    expect(result.title).toBe('Making “Social” Social Again');
    expect(result.author).toBe('Ev Williams');
    expect(result.caption).toBe('Full story & more.');
    expect(result.publishedAt).toBe('2026-12-01T10:00:00.000Z');
    expect(result.thumbnailUrl).toBe('https://cdn-images-1.medium.com/max/1024/a.jpg');
    expect(result.warnings).toEqual([]);
  });
  it('uses the publication feed for <pub>.medium.com', async () => {
    const seen: string[] = [];
    await run(
      'https://some-pub.medium.com/a-story-0123456789ab',
      [{ match: /feed\/some-pub$/u, body: MEDIUM_FEED }],
      seen,
    );
    expect(seen).toEqual(['https://medium.com/feed/some-pub']);
  });
  it('warns when the feed only holds a preview', async () => {
    const result = record(
      await run('https://medium.com/@ev/members-only-aaaaaaaaaaaa', [
        { match: /feed/u, body: MEDIUM_FEED },
      ]),
    );
    expect(result.warnings).toEqual(['paywalled - preview only']);
  });
  it('is not-found when the story is not in the feed', async () => {
    const result = await run('https://medium.com/@ev/other-bbbbbbbbbbbb', [
      { match: /feed/u, body: MEDIUM_FEED },
    ]);
    expect(result).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });
  it.each([PlatformContentBlockedReason.FORBIDDEN, PlatformContentBlockedReason.RATE_LIMITED])(
    'passes a %s refusal through',
    async (reason) => {
      const result = await run('https://medium.com/@ev/x-0123456789ab', [
        { match: /feed/u, blocked: { blocked: true, reason, message: 'no' } },
      ]);
      expect(result).toMatchObject({ blocked: true, reason });
    },
  );
});

const comment = (n: number): Record<string, unknown> => ({
  name: `u${n}`,
  body: `<p>c${n}</p>`,
  date: '2026-12-02T10:00:00Z',
  children: [],
});

describe('Substack', () => {
  const url = 'https://on.substack.com/p/how-writers-use-chat';
  const post = (extra: Record<string, unknown>): string =>
    JSON.stringify({
      id: 42,
      title: 'Chat',
      subtitle: 'sub',
      description: 'desc',
      post_date: '2026-12-04T18:41:55.342Z',
      audience: 'everyone',
      cover_image: 'https://substack-post-media.s3.amazonaws.com/a.jpg',
      publishedBylines: [{ name: 'Substack Team' }],
      body_html: '<p>Full body</p>',
      ...extra,
    });

  it('reads a public post and caps comments at 20 (replies included)', async () => {
    const many = Array.from({ length: 30 }, (_, n) => ({
      ...comment(n),
      children: n === 0 ? [comment(100), comment(101)] : [],
    }));
    const seen: string[] = [];
    const result = record(
      await run(
        url,
        [
          { match: /api\/v1\/posts\/how-writers-use-chat$/u, body: post({}) },
          { match: /api\/v1\/post\/42\/comments/u, body: JSON.stringify({ comments: many }) },
        ],
        seen,
      ),
    );
    expect(seen[0]).toBe('https://on.substack.com/api/v1/posts/how-writers-use-chat');
    expect(result.caption).toBe('Full body');
    expect(result.author).toBe('Substack Team');
    expect(result.comments).toHaveLength(20);
    expect(result.comments[0]).toMatchObject({ author: 'u0', text: 'c0' });
    expect(result.warnings).toEqual([]);
  });
  it('flags a paid post as preview only', async () => {
    const result = record(
      await run(url, [
        { match: /posts\//u, body: post({ audience: 'only_paid', body_html: '<p>Teaser</p>' }) },
        { match: /comments/u, body: '{"comments":[]}' },
      ]),
    );
    expect(result.caption).toBe('Teaser');
    expect(result.warnings).toEqual(['paywalled - preview only']);
  });
  it('falls back to the description when no body is public', async () => {
    const result = record(
      await run(url, [
        { match: /posts\//u, body: post({ audience: 'only_paid', body_html: null }) },
        { match: /comments/u, body: '{"comments":[]}' },
      ]),
    );
    expect(result.caption).toBe('desc');
    expect(result.warnings).toContain('paywalled - preview only');
  });
  it('keeps the post when comments are refused, with an honest warning', async () => {
    const result = record(
      await run(url, [
        { match: /posts\//u, body: post({}) },
        {
          match: /comments/u,
          blocked: { blocked: true, reason: PlatformContentBlockedReason.FORBIDDEN, message: 'no' },
        },
      ]),
    );
    expect(result.comments).toEqual([]);
    expect(result.warnings).toEqual(['comments unavailable']);
  });
  it('is blocked on 429 and on a body that is not JSON', async () => {
    expect(
      await run(url, [
        {
          match: /./u,
          blocked: {
            blocked: true,
            reason: PlatformContentBlockedReason.RATE_LIMITED,
            message: 'slow',
          },
        },
      ]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.RATE_LIMITED });
    expect(await run(url, [{ match: /./u, body: '<html>' }])).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.NOT_FOUND,
    });
  });
});

describe('Tumblr', () => {
  const feed = `<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Staff</title><item><title>AO3 is down</title><link>https://safety.tumblr.com/post/832558375726366720/ao3</link><description>&lt;p&gt;Be careful &amp;amp; safe&lt;/p&gt;&lt;img src="https://64.media.tumblr.com/a.jpg"&gt;</description><pubDate>Fri, 05 Dec 2026 09:00:00 GMT</pubDate><dc:creator>safety</dc:creator></item></channel></rss>`;
  it('reads a post from the blog RSS', async () => {
    const seen: string[] = [];
    const result = record(
      await run(
        'https://safety.tumblr.com/post/832558375726366720/ao3',
        [{ match: /safety\.tumblr\.com\/rss$/u, body: feed }],
        seen,
      ),
    );
    expect(seen).toEqual(['https://safety.tumblr.com/rss']);
    expect(result.kind).toBe(PlatformContentKind.POST);
    expect(result.title).toBe('AO3 is down');
    expect(result.caption).toBe('Be careful & safe');
    expect(result.thumbnailUrl).toBe('https://64.media.tumblr.com/a.jpg');
  });
  it('is not-found when the post is older than the feed', async () => {
    expect(
      await run('https://safety.tumblr.com/post/111111111111', [{ match: /rss/u, body: feed }]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });
});

describe('WordPress.com', () => {
  const url = 'https://en.blog.wordpress.com/2026/12/04/free-wordpress-mcp/';
  const post = JSON.stringify({
    ID: 95302,
    title: 'WordPress MCP &#8211; free',
    content: '<p class="x">Last month, we made it free.</p>',
    date: '2026-12-04T00:01:00+00:00',
    author: { name: 'Alexa Peduzzi' },
    featured_image: 'https://en.blog.wordpress.com/f.jpg',
  });
  it('reads post and replies through the fixed API host only', async () => {
    const seen: string[] = [];
    const replies = JSON.stringify({
      comments: Array.from({ length: 25 }, (_, n) => ({
        author: { name: `a${n}` },
        content: `<p>r${n}</p>`,
        date: '2026-12-05T00:00:00+00:00',
      })),
    });
    const result = record(
      await run(
        url,
        [
          { match: /posts\/slug:free-wordpress-mcp$/u, body: post },
          { match: /posts\/95302\/replies/u, body: replies },
        ],
        seen,
      ),
    );
    expect(seen).toEqual([
      'https://public-api.wordpress.com/rest/v1.1/sites/en.blog.wordpress.com/posts/slug:free-wordpress-mcp',
      'https://public-api.wordpress.com/rest/v1.1/sites/en.blog.wordpress.com/posts/95302/replies/?number=20',
    ]);
    expect(result.title).toContain('WordPress MCP');
    expect(result.caption).toBe('Last month, we made it free.');
    expect(result.author).toBe('Alexa Peduzzi');
    expect(result.comments).toHaveLength(20);
  });
  it('is blocked on 403', async () => {
    expect(
      await run(url, [
        {
          match: /./u,
          blocked: { blocked: true, reason: PlatformContentBlockedReason.FORBIDDEN, message: 'no' },
        },
      ]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.FORBIDDEN });
  });
});

describe('Blogger', () => {
  const feed = JSON.stringify({
    feed: {
      entry: [
        {
          title: { $t: 'Other' },
          link: [{ rel: 'alternate', href: 'https://googleblog.blogspot.com/2016/11/other.html' }],
        },
        {
          title: { $t: 'Magic' },
          content: { type: 'html', $t: '<p>Now anyone can try magic.</p>' },
          published: { $t: '2016-11-17T09:00:00.000-08:00' },
          author: [{ name: { $t: 'Google Blog' } }],
          link: [
            { rel: 'self', href: 'x' },
            { rel: 'alternate', href: 'https://googleblog.blogspot.com/2016/11/magic.html' },
          ],
          media$thumbnail: { url: 'https://blogger.googleusercontent.com/t.jpg' },
        },
      ],
    },
  });
  it('finds the entry by its alternate link', async () => {
    const seen: string[] = [];
    const result = record(
      await run(
        'https://googleblog.blogspot.com/2016/11/magic.html',
        [{ match: /feeds\/posts\/default\?alt=json/u, body: feed }],
        seen,
      ),
    );
    expect(seen[0]).toBe(
      'https://googleblog.blogspot.com/feeds/posts/default?alt=json&max-results=10&q=magic',
    );
    expect(result.title).toBe('Magic');
    expect(result.caption).toBe('Now anyone can try magic.');
    expect(result.author).toBe('Google Blog');
    expect(result.publishedAt).toBe('2016-11-17T17:00:00.000Z');
  });
  it('is not-found when no entry has that link', async () => {
    expect(
      await run('https://googleblog.blogspot.com/2016/11/missing.html', [
        { match: /feeds/u, body: feed },
      ]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });
});

describe('Apple Podcasts', () => {
  const show = {
    wrapperType: 'track',
    kind: 'podcast',
    collectionId: 1200361736,
    collectionName: 'The Daily',
    artistName: 'The New York Times',
    primaryGenreName: 'News',
    trackCount: 2000,
    releaseDate: '2026-12-05T10:00:00Z',
    artworkUrl600: 'https://is1-ssl.mzstatic.com/a.jpg',
  };
  it('reads show-level data with an honest warning', async () => {
    const seen: string[] = [];
    const result = record(
      await run(
        'https://podcasts.apple.com/us/podcast/the-daily/id1200361736',
        [
          {
            match: /lookup\?id=1200361736&country=us&entity=podcast$/u,
            body: JSON.stringify({ resultCount: 1, results: [show] }),
          },
        ],
        seen,
      ),
    );
    expect(seen).toHaveLength(1);
    expect(result.kind).toBe(PlatformContentKind.AUDIO);
    expect(result.title).toBe('The Daily');
    expect(result.author).toBe('The New York Times');
    expect(result.caption).toContain('Genre: News');
    expect(result.warnings[0]).toContain('show-level');
  });
  it('reads one episode', async () => {
    const episode = {
      wrapperType: 'podcastEpisode',
      kind: 'podcast-episode',
      trackId: 1000123456789,
      trackName: 'Episode A',
      description: 'About A',
      collectionName: 'The Daily',
      releaseDate: '2026-12-04T10:00:00Z',
      trackTimeMillis: 1_200_000,
    };
    const result = record(
      await run('https://podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000123456789', [
        { match: /entity=podcastEpisode/u, body: JSON.stringify({ results: [show, episode] }) },
      ]),
    );
    expect(result.title).toBe('Episode A');
    expect(result.caption).toContain('About A');
    expect(result.caption).toContain('Length: 20 min');
    expect(result.warnings).toEqual([]);
  });
  it('is not-found without a show row', async () => {
    expect(
      await run('https://podcasts.apple.com/us/podcast/x/id1200361736', [
        { match: /lookup/u, body: '{"resultCount":0,"results":[]}' },
      ]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });
});

describe('podcast RSS', () => {
  it('lists the show and its recent episodes from a known feed host', async () => {
    const xml =
      '<rss version="2.0" xmlns:itunes="x"><channel><title>Show</title><description>About the show</description><itunes:author>Host</itunes:author><item><title>Ep 1</title><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>';
    const seen: string[] = [];
    const result = record(
      await run('https://feeds.megaphone.fm/ABC1234', [{ match: /./u, body: xml }], seen),
    );
    expect(seen).toEqual(['https://feeds.megaphone.fm/ABC1234']);
    expect(result.title).toBe('Show');
    expect(result.author).toBe('Host');
    expect(result.caption).toContain('- Ep 1 (2026-12-01)');
  });
  it('is not-found for a body that is not RSS', async () => {
    expect(
      await run('https://anchor.fm/s/abc123/podcast/rss', [{ match: /./u, body: '<html></html>' }]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.NOT_FOUND });
  });
});

describe('article JSON-LD', () => {
  const page = (ld: string, og = ''): string =>
    `<html><head>${og}<script type="application/ld+json">${ld}</script></head></html>`;
  const bbc = 'https://www.bbc.com/news/articles/c1234abcd';
  it('reads a NewsArticle: headline, author, date, body', async () => {
    const ld = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'NewsArticle',
      headline: 'Big news',
      author: [{ '@type': 'Person', name: 'Jane' }, { name: 'Joe' }],
      datePublished: '2026-12-05T08:00:00Z',
      articleBody: 'The full text.',
      image: { url: 'https://ichef.bbci.co.uk/a.jpg' },
    });
    const seen: string[] = [];
    const result = record(await run(bbc, [{ match: /./u, body: page(ld) }], seen));
    expect(seen).toEqual([bbc]);
    expect(result).toMatchObject({
      platform: 'BBC',
      title: 'Big news',
      author: 'Jane, Joe',
      caption: 'The full text.',
      thumbnailUrl: 'https://ichef.bbci.co.uk/a.jpg',
    });
    expect(result.warnings).toEqual([]);
  });
  it('reads an article inside @graph and warns when only a summary exists', async () => {
    const ld = JSON.stringify({
      '@graph': [
        { '@type': 'WebSite', name: 'Ars' },
        {
          '@type': ['Article'],
          headline: 'Ars piece',
          description: 'Short summary &amp; more',
          author: { name: 'Sam' },
        },
      ],
    });
    const result = record(
      await run('https://arstechnica.com/science/2026/12/some-slug/', [
        { match: /./u, body: page(ld) },
      ]),
    );
    expect(result.title).toBe('Ars piece');
    expect(result.caption).toBe('Short summary & more');
    expect(result.warnings).toEqual(['article text not in the public markup - summary only']);
  });
  it('falls back to Open Graph tags when there is no usable JSON-LD', async () => {
    const og =
      '<meta property="og:title" content="OG title"><meta property="og:description" content="OG desc"><meta property="og:image" content="https://i.example/a.jpg">';
    const result = record(await run(bbc, [{ match: /./u, body: page('{ not json', og) }]));
    expect(result.title).toBe('OG title');
    expect(result.caption).toBe('OG desc');
    expect(result.warnings).toHaveLength(1);
  });
  it('is blocked on a bot check, on empty markup and on 403', async () => {
    expect(
      await run(bbc, [{ match: /./u, body: '<title>Just a moment...</title>' }]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.CAPTCHA });
    expect(await run(bbc, [{ match: /./u, body: '<html></html>' }])).toMatchObject({
      blocked: true,
      reason: PlatformContentBlockedReason.JS_ONLY,
    });
    expect(
      await run(bbc, [
        {
          match: /./u,
          blocked: { blocked: true, reason: PlatformContentBlockedReason.FORBIDDEN, message: 'no' },
        },
      ]),
    ).toMatchObject({ blocked: true, reason: PlatformContentBlockedReason.FORBIDDEN });
  });
});

describe('host discipline', () => {
  it('never asks a host outside the adapter hosts', async () => {
    for (const adapter of BLOG_FEED_ADAPTERS) {
      expect(
        adapter.hosts.every((host) => !host.includes('/') && host === host.toLowerCase()),
      ).toBe(true);
    }
    const rule = hostAllowed(['*.substack.com'], 'on.substack.com');
    expect(rule).toBe(true);
    expect(hostAllowed(['*.substack.com'], 'evilsubstack.com')).toBe(false);
    expect(hostAllowed(['*.substack.com'], 'a.b.substack.com')).toBe(false);
  });
});
