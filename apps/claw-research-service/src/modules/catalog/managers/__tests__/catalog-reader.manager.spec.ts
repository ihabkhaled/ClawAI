import { ResearchReadRoute } from '../../../../generated/prisma';
import { CatalogProtocol } from '../../enums/catalog-protocol.enum';
import { CatalogReaderManager } from '../catalog-reader.manager';
import type { CatalogFetched, CatalogFetcher } from '../../types/catalog-reader.types';

const LIMITS = { maxItems: 20, maxChars: 100_000, maxAttempts: 8 };
const TARGET = {
  domain: 'news.example.com',
  homeUrl: 'https://news.example.com/',
  feedUrl: null,
  isForum: false,
};
const RSS =
  '<rss><channel><item><title>A</title><link>https://news.example.com/a</link></item></channel></rss>';

function page(body: string, extra: Partial<CatalogFetched> = {}): CatalogFetched {
  return {
    finalUrl: 'https://news.example.com/',
    mimeType: 'text/html',
    body,
    feedUrls: [],
    jsonLd: [],
    ...extra,
  };
}

function fakeFetcher(answers: Record<string, CatalogFetched | null>): {
  fetcher: CatalogFetcher;
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    fetcher: (url) => {
      asked.push(url);
      const answer = answers[url];
      return Promise.resolve(
        answer === undefined || answer === null ? null : { ...answer, finalUrl: url },
      );
    },
  };
}

describe('CatalogReaderManager', () => {
  const manager = new CatalogReaderManager();

  it('uses the saved feed first and asks nothing else when it works', async () => {
    const { fetcher, asked } = fakeFetcher({ 'https://news.example.com/rss': page(RSS) });
    const run = await manager.read(
      { ...TARGET, feedUrl: 'https://news.example.com/rss' },
      fetcher,
      LIMITS,
    );
    expect(run.result?.protocol).toBe(CatalogProtocol.RSS);
    expect(run.result?.route).toBe(ResearchReadRoute.FEED);
    expect(asked).toEqual(['https://news.example.com/rss']);
  });

  it('follows a feed the home page advertises', async () => {
    const { fetcher } = fakeFetcher({
      'https://news.example.com/': page('<html></html>', { feedUrls: ['/atom-feed.xml'] }),
      'https://news.example.com/atom-feed.xml': page(RSS),
    });
    const run = await manager.read(TARGET, fetcher, LIMITS);
    expect(run.result?.feedUrl).toBe('https://news.example.com/atom-feed.xml');
  });

  it('reads WordPress REST when the page says WordPress', async () => {
    const posts = JSON.stringify([
      { link: 'https://news.example.com/p', title: { rendered: 'P' } },
    ]);
    const { fetcher } = fakeFetcher({
      'https://news.example.com/': page('<link rel="https://api.w.org/" href="/wp-json/">'),
      'https://news.example.com/wp-json/wp/v2/posts?_fields=link,title,date,excerpt&per_page=10':
        page(posts),
    });
    const run = await manager.read(TARGET, fetcher, LIMITS);
    expect(run.result?.protocol).toBe(CatalogProtocol.WORDPRESS);
    expect(run.result?.route).toBe(ResearchReadRoute.API);
  });

  it('reads Discourse for a forum row', async () => {
    const latest = JSON.stringify({ topic_list: { topics: [{ id: 1, slug: 's', title: 'T' }] } });
    const { fetcher } = fakeFetcher({
      'https://news.example.com/latest.json?no_definitions=true': page(latest),
    });
    const run = await manager.read({ ...TARGET, isForum: true }, fetcher, LIMITS);
    expect(run.result?.protocol).toBe(CatalogProtocol.DISCOURSE);
  });

  it('falls back to a news sitemap, then to a guessed feed path', async () => {
    const sitemap =
      '<urlset xmlns:news="n"><url><loc>https://news.example.com/n</loc><news:news><news:title>N</news:title></news:news></url></urlset>';
    const viaSitemap = await manager.read(
      TARGET,
      fakeFetcher({ 'https://news.example.com/news-sitemap.xml': page(sitemap) }).fetcher,
      LIMITS,
    );
    expect(viaSitemap.result?.protocol).toBe(CatalogProtocol.NEWS_SITEMAP);
    const viaGuess = await manager.read(
      TARGET,
      fakeFetcher({ 'https://news.example.com/feed': page(RSS) }).fetcher,
      LIMITS,
    );
    expect(viaGuess.result?.protocol).toBe(CatalogProtocol.RSS);
  });

  it('falls back to JSON-LD articles of the home page', async () => {
    const home = page('<html></html>', {
      jsonLd: [{ '@type': 'NewsArticle', headline: 'H', url: 'https://news.example.com/h' }],
    });
    const run = await manager.read(
      TARGET,
      fakeFetcher({ 'https://news.example.com/': home }).fetcher,
      { ...LIMITS, maxAttempts: 1 },
    );
    expect(run.result?.protocol).toBe(CatalogProtocol.JSON_LD);
    expect(run.result?.route).toBe(ResearchReadRoute.LIVE);
  });

  it('never makes more requests than the attempt limit, and says nothing when nothing works', async () => {
    const { fetcher, asked } = fakeFetcher({});
    const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 3 });
    expect(run.result).toBeNull();
    expect(asked).toHaveLength(3);
    expect(run.attempts.every((attempt) => !attempt.ok)).toBe(true);
  });

  it('refuses a feed that declares entities and a body over the size limit', async () => {
    const bomb =
      '<?xml version="1.0"?><!DOCTYPE r [<!ENTITY a "b">]><rss><channel><item><link>https://news.example.com/x</link></item></channel></rss>';
    const run = await manager.read(
      { ...TARGET, feedUrl: 'https://news.example.com/rss' },
      fakeFetcher({ 'https://news.example.com/rss': page(bomb) }).fetcher,
      { ...LIMITS, maxAttempts: 1 },
    );
    expect(run.result).toBeNull();
    expect(run.attempts[0]?.reason).toBe('XML refused');
    const big = await manager.read(
      { ...TARGET, feedUrl: 'https://news.example.com/rss' },
      fakeFetcher({ 'https://news.example.com/rss': page(RSS) }).fetcher,
      { ...LIMITS, maxChars: 10, maxAttempts: 1 },
    );
    expect(big.result).toBeNull();
    expect(big.attempts[0]?.reason).toBe('body over the size limit');
  });

  it('reads a Mastodon-family site through nodeinfo and its public timeline, and nothing for other software', async () => {
    const answers = {
      'https://m.example/.well-known/nodeinfo': page(
        JSON.stringify({
          links: [
            {
              rel: 'http://nodeinfo.diaspora.software/ns/schema/2.0',
              href: 'https://m.example/nodeinfo/2.0',
            },
          ],
        }),
      ),
      'https://m.example/nodeinfo/2.0': page('{"software":{"name":"mastodon"}}'),
      'https://m.example/api/v1/timelines/public?local=true&limit=20': page(
        JSON.stringify([{ url: 'https://m.example/@a/1', content: 'Hi' }]),
      ),
    };
    const target = {
      domain: 'm.example',
      homeUrl: 'https://m.example/',
      feedUrl: null,
      isForum: false,
    };
    const run = await manager.read(target, fakeFetcher(answers).fetcher, {
      ...LIMITS,
      maxAttempts: 20,
    });
    expect(run.result?.protocol).toBe(CatalogProtocol.ACTIVITYPUB);
  });

  it('refuses a nodeinfo schema address on another host', async () => {
    const answers = {
      'https://m.example/.well-known/nodeinfo': page(
        JSON.stringify({
          links: [
            {
              rel: 'http://nodeinfo.diaspora.software/ns/schema/2.0',
              href: 'https://evil.example/nodeinfo',
            },
          ],
        }),
      ),
    };
    const { fetcher, asked } = fakeFetcher(answers);
    await manager.read(
      { domain: 'm.example', homeUrl: 'https://m.example/', feedUrl: null, isForum: false },
      fetcher,
      { ...LIMITS, maxAttempts: 20 },
    );
    expect(asked.some((url) => url.includes('evil.example'))).toBe(false);
  });

  it('reports the page oEmbed endpoint without fetching it', async () => {
    const home = page('<link rel="alternate" type="application/json+oembed" href="/oembed?u=1">');
    const { asked, fetcher } = fakeFetcher({ 'https://news.example.com/': home });
    const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 1 });
    expect(run.oembedUrl).toBe('https://news.example.com/oembed?u=1');
    expect(asked).toEqual(['https://news.example.com/']);
  });
  describe('the oEmbed reader (seventh protocol)', () => {
    const OEMBED_HOME = page(
      '<html><head><link rel="alternate" type="application/json+oembed" href="/oembed?u=1"></head></html>',
    );
    const OEMBED_BODY = JSON.stringify({
      version: '1.0',
      type: 'rich',
      title: 'The home page',
      author_name: 'The Editor',
      html: '<p>Words of the page</p><script>alert(1)</script>',
    });

    it('fetches the advertised endpoint after the feed readers failed and keeps title, author and words', async () => {
      const { fetcher, asked } = fakeFetcher({
        'https://news.example.com/': OEMBED_HOME,
        'https://news.example.com/oembed?u=1': page(OEMBED_BODY),
      });
      const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 30 });
      expect(run.result?.protocol).toBe(CatalogProtocol.OEMBED);
      expect(run.result?.route).toBe(ResearchReadRoute.API);
      expect(run.result?.feedUrl).toBe('https://news.example.com/oembed?u=1');
      expect(run.result?.items).toEqual([
        {
          url: 'https://news.example.com/',
          title: 'The home page',
          publishedAt: null,
          summary: 'The Editor · Words of the page',
        },
      ]);
      expect(JSON.stringify(run.result)).not.toContain('alert');
      expect(asked).toContain('https://news.example.com/oembed?u=1');
    });

    it('never fetches an endpoint on another site, a lookalike host or a non-http scheme', async () => {
      for (const href of [
        'https://evil.example/oembed',
        'https://news.example.com.evil.example/oembed',
        'https://evilnews.example.com.evil/x',
        'javascript:alert(1)',
        'http://169.254.169.254/latest',
      ]) {
        const { fetcher, asked } = fakeFetcher({
          'https://news.example.com/': page(
            `<link rel="alternate" type="application/json+oembed" href="${href}">`,
          ),
        });
        const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 30 });
        expect(run.result?.protocol).not.toBe(CatalogProtocol.OEMBED);
        expect(asked.some((url) => url.includes('evil.example') || url.includes('169.254'))).toBe(
          false,
        );
      }
    });

    it('a sub-domain endpoint of the source is allowed', async () => {
      const { fetcher } = fakeFetcher({
        'https://news.example.com/': page(
          '<link rel="alternate" type="application/json+oembed" href="https://oembed.news.example.com/o">',
        ),
        'https://oembed.news.example.com/o': page(OEMBED_BODY),
      });
      const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 30 });
      expect(run.result?.protocol).toBe(CatalogProtocol.OEMBED);
    });

    it('an answer that is not an oEmbed document, or is over the size limit, is a failed attempt and the run goes on', async () => {
      for (const body of [
        '<html>404</html>',
        JSON.stringify({ version: '1.0', type: 'x' }),
        'x'.repeat(200_000),
      ]) {
        const { fetcher } = fakeFetcher({
          'https://news.example.com/': OEMBED_HOME,
          'https://news.example.com/oembed?u=1': page(body),
        });
        const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 30 });
        expect(run.result).toBeNull();
        const attempt = run.attempts.find((entry) => entry.protocol === CatalogProtocol.OEMBED);
        expect(attempt?.ok).toBe(false);
        expect(attempt?.reason).not.toBeNull();
      }
    });

    it('a refused or failed endpoint fetch (robots, SSRF, size) leaves the result empty, never an error', async () => {
      const { fetcher } = fakeFetcher({ 'https://news.example.com/': OEMBED_HOME });
      const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 30 });
      expect(run.result).toBeNull();
      expect(run.oembedUrl).toBe('https://news.example.com/oembed?u=1');
    });

    it('costs one attempt of the budget and never goes past it', async () => {
      const { fetcher, asked } = fakeFetcher({
        'https://news.example.com/': OEMBED_HOME,
        'https://news.example.com/oembed?u=1': page(OEMBED_BODY),
      });
      const run = await manager.read(TARGET, fetcher, { ...LIMITS, maxAttempts: 2 });
      expect(run.attempts.length).toBeLessThanOrEqual(2);
      expect(asked.length).toBeLessThanOrEqual(2);
    });
  });
});
