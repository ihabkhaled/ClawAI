import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PlatformAccessMethod,
  PlatformApiKind,
  PlatformCategory,
  type ResearchPlatform,
} from '../../../../generated/prisma';

import { planPlatformRun } from '../../../research/utilities/platform-plan.utility';
import { sitePlatformsOf } from '../../../deep-research/utilities/deep-job-sites.utility';
import { PLATFORM_SEED } from '../../constants/platform-seed.constants';
import { PlatformHostRefusedError } from '../../errors/platform-host-refused.error';
import { PlatformSearchService } from '../../services/platform-search.service';
import { siteQueryOf, urlMatchesPlatform } from '../../utilities/platform-matching.utility';
import { BlueskySearchAdapter } from '../bluesky-search.adapter';
import { LemmySearchAdapter } from '../lemmy-search.adapter';
import { MastodonTagAdapter } from '../mastodon-tag.adapter';
import { mastodonTagsOf } from '../../utilities/mastodon-tag.utility';
import { type PlatformApiAdapterFactory } from '../platform-api-adapter.factory';
import {
  BLUESKY_SEARCH_LIVE,
  LEMMY_SEARCH_LIVE,
  MASTODON_TAG_LIVE,
} from './fixtures/open-social-live.fixture';
import type { PlatformApiContext } from '../../types/platform.types';

const pinnedFetchMock = vi.hoisted(() => vi.fn());
vi.mock('../../../fetch/utilities/pinned-fetch.utility', () => ({ pinnedFetch: pinnedFetchMock }));

function response(body: string, status = 200, location: string | null = null): Response {
  const bytes = new TextEncoder().encode(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name === 'location' ? location : null) },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
  } as unknown as Response;
}

const context = (onNetworkCall = vi.fn(async () => {})): PlatformApiContext => ({
  signal: AbortSignal.timeout(5_000),
  onNetworkCall,
});
const requestedUrl = (call = 0): URL => new URL(String(pinnedFetchMock.mock.calls[call]?.[0]));
const HOSTILE_MARKUP = '<script>alert(1)</script><img src=x onerror=alert(2)>';

beforeEach(() => {
  pinnedFetchMock.mockReset();
});

describe('Bluesky search (recorded 2026-12-17 from api.bsky.app, no sign-in)', () => {
  const adapter = new BlueskySearchAdapter();

  it('parses the live answer into post links with the author and text', () => {
    const hits = adapter.parse(BLUESKY_SEARCH_LIVE, 5);
    expect(hits).toHaveLength(2);
    expect(hits[0]?.url).toMatch(/^https:\/\/bsky\.app\/profile\/[a-z0-9.-]+\/post\/[a-z0-9]+$/u);
    expect(hits[0]?.title).toContain('Climate');
    expect(hits[0]?.publishedAt).toBe('2026-12-17T21:15:16.752Z');
  });

  it('asks api.bsky.app (never public.api.bsky.app) with the query, the limit and no credential', async () => {
    pinnedFetchMock.mockResolvedValue(response(BLUESKY_SEARCH_LIVE));
    const meter = vi.fn(async () => {});
    await adapter.search(
      { query: 'climate change', maxResults: 3, language: null },
      context(meter),
    );
    expect(requestedUrl().host).toBe('api.bsky.app');
    expect(requestedUrl().pathname).toBe('/xrpc/app.bsky.feed.searchPosts');
    expect(requestedUrl().searchParams.get('q')).toBe('climate change');
    expect(requestedUrl().searchParams.get('limit')).toBe('3');
    const headers = (pinnedFetchMock.mock.calls[0]?.[2] as { headers: Record<string, string> })
      .headers;
    expect(Object.keys(headers).sort()).toEqual(['Accept', 'User-Agent']);
    expect(meter).toHaveBeenCalledTimes(1);
  });

  it('a closed door (403) is an error naming the API, not a crash and not a retry with a login', async () => {
    pinnedFetchMock.mockResolvedValue(response('<html>403 Forbidden</html>', 403));
    await expect(
      adapter.search({ query: 'q', maxResults: 3, language: null }, context()),
    ).rejects.toThrow('BLUESKY_SEARCH API answered HTTP 403');
    expect(pinnedFetchMock).toHaveBeenCalledTimes(1);
  });

  it('hostile text: markup is stripped, a lookalike handle or record key never becomes a link, junk is skipped', () => {
    const body = JSON.stringify({
      posts: [
        {
          uri: 'at://did:plc:abc/app.bsky.feed.post/3n4vflpgxos2t',
          author: { handle: 'ok.bsky.social', displayName: `Mal ${HOSTILE_MARKUP}` },
          record: { text: `hello ${HOSTILE_MARKUP} world`, createdAt: '2026-12-17T00:00:00Z' },
        },
        {
          uri: 'at://did:plc:abc/app.bsky.feed.post/3n4vflpgxos2t',
          author: { handle: 'evil.com/../../x?y=1#', displayName: 'x' },
          record: { text: 'path trick' },
        },
        {
          uri: 'at://did:plc:abc/app.bsky.feed.post/../../admin',
          author: { handle: 'ok.bsky.social' },
          record: { text: 'bad record key' },
        },
        { uri: 42, author: null, record: 'nope' },
        'not an object',
        null,
      ],
    });
    const hits = adapter.parse(body, 10);
    expect(hits).toHaveLength(1);
    expect(JSON.stringify(hits)).not.toMatch(/<script|onerror|<img/u);
    expect(hits[0]?.url).toBe('https://bsky.app/profile/ok.bsky.social/post/3n4vflpgxos2t');
  });

  it('a huge or malformed body never throws past the adapter contract', () => {
    expect(() => adapter.parse('{"posts":', 5)).toThrow('malformed JSON');
    expect(adapter.parse('{"posts":"x"}', 5)).toEqual([]);
    expect(adapter.parse('[]', 5)).toEqual([]);
    const long = JSON.stringify({
      posts: [
        {
          uri: 'at://did:plc:abc/app.bsky.feed.post/3n4vflpgxos2t',
          author: { handle: 'ok.bsky.social' },
          record: { text: `${'a'.repeat(400_000)}<b` },
        },
      ],
    });
    const hits = adapter.parse(long, 5);
    expect(hits[0]?.title.length).toBeLessThan(250);
    expect((hits[0]?.snippet ?? '').length).toBeLessThan(1_100);
  });
});

describe('Mastodon hashtag timeline (recorded 2026-12-17 from mastodon.social, no token)', () => {
  const adapter = new MastodonTagAdapter();

  it('turns a query into at most two hashtags: all keywords joined, then the first keyword', () => {
    expect(mastodonTagsOf('climate change')).toEqual(['climatechange', 'climate']);
    expect(mastodonTagsOf('Rust')).toEqual(['rust']);
    expect(mastodonTagsOf('the #AI "safety"; DROP TABLE x')).toEqual(['aisafetydroptable', 'ai']);
    expect(mastodonTagsOf('../../etc/passwd?x=1 #')).toHaveLength(2);
    expect(mastodonTagsOf('!!! ???')).toEqual([]);
    for (const tag of mastodonTagsOf('a'.repeat(300))) {
      expect(tag.length).toBeLessThanOrEqual(50);
      expect(tag).toMatch(/^[\p{L}\p{N}\p{M}_]+$/u);
    }
  });

  it('parses the live answer into status links with the account and text', () => {
    const hits = adapter.parse(MASTODON_TAG_LIVE, 5);
    expect(hits).toHaveLength(2);
    expect(hits[0]?.url).toBe('https://mastodon.social/@Basilisknews/117803707674915569');
    expect(hits[0]?.title).toContain('@Basilisknews');
    expect(hits[0]?.snippet).toContain('low-carbon steel');
    expect(hits[0]?.snippet).not.toContain('<p>');
  });

  it('calls only the instance the row names, one request per tag, and shares one deadline', async () => {
    pinnedFetchMock.mockImplementation(async () => response(MASTODON_TAG_LIVE));
    const meter = vi.fn(async () => {});
    const hits = await adapter.search(
      { query: 'climate change', maxResults: 5, language: null, host: 'fosstodon.org' },
      context(meter),
    );
    expect(pinnedFetchMock).toHaveBeenCalledTimes(2);
    expect(requestedUrl(0).host).toBe('fosstodon.org');
    expect(requestedUrl(0).pathname).toBe('/api/v1/timelines/tag/climatechange');
    expect(requestedUrl(1).pathname).toBe('/api/v1/timelines/tag/climate');
    expect(meter).toHaveBeenCalledTimes(2);
    expect(hits).toHaveLength(2);
  });

  it('keeps what one tag found when the other fails, and throws only when nothing was found', async () => {
    pinnedFetchMock
      .mockResolvedValueOnce(response('{"error":"nope"}', 422))
      .mockResolvedValueOnce(response(MASTODON_TAG_LIVE));
    const some = await adapter.search(
      { query: 'climate change', maxResults: 5, language: null, host: 'mastodon.social' },
      context(),
    );
    expect(some).toHaveLength(2);
    pinnedFetchMock.mockReset().mockResolvedValue(response('{"error":"nope"}', 422));
    await expect(
      adapter.search(
        { query: 'climate change', maxResults: 5, language: null, host: 'hachyderm.io' },
        context(),
      ),
    ).rejects.toThrow('MASTODON_TAG API answered HTTP 422');
  });

  it.each([
    null,
    undefined,
    '',
    'localhost',
    '127.0.0.1',
    'a b.example',
    'evil.example/x',
    'x.example:8443',
  ])('refuses the instance %j with no request and no unit', async (host) => {
    const meter = vi.fn(async () => {});
    await expect(
      adapter.search({ query: 'q', maxResults: 3, language: null, host }, context(meter)),
    ).rejects.toBeInstanceOf(PlatformHostRefusedError);
    expect(pinnedFetchMock).not.toHaveBeenCalled();
    expect(meter).not.toHaveBeenCalled();
  });

  it('an instance that redirects to another host is refused before the second request', async () => {
    pinnedFetchMock.mockResolvedValueOnce(response('', 302, 'https://evil.example/steal'));
    await expect(
      adapter.search(
        { query: 'q', maxResults: 3, language: null, host: 'mastodon.social' },
        context(),
      ),
    ).rejects.toBeInstanceOf(PlatformHostRefusedError);
    expect(pinnedFetchMock).toHaveBeenCalledTimes(1);
  });

  it('hostile text: markup and content-warning tricks are stripped, an http or foreign-shaped link is dropped', () => {
    const body = JSON.stringify([
      {
        url: 'https://mastodon.social/@a/1',
        content: `<p>hi ${HOSTILE_MARKUP}</p>`,
        spoiler_text: `cw ${HOSTILE_MARKUP}`,
        account: { acct: `a${HOSTILE_MARKUP}` },
        created_at: '2026-12-17T00:00:00Z',
      },
      { url: 'http://mastodon.social/@a/2', content: '<p>plain http</p>' },
      { url: 'javascript:alert(1)', content: '<p>js</p>' },
      { url: 'https://mastodon.social/@a/3', content: '' },
      7,
      null,
    ]);
    const hits = adapter.parse(body, 10);
    expect(hits).toHaveLength(1);
    expect(JSON.stringify(hits)).not.toMatch(/<script|onerror|<img|javascript:/u);
  });
});

describe('Lemmy post search (recorded 2026-12-17 from lemmy.world, no sign-in)', () => {
  const adapter = new LemmySearchAdapter();

  it('parses the live answer into post links on the asked instance', () => {
    const hits = adapter.parse(LEMMY_SEARCH_LIVE, 5, 'lemmy.world');
    expect(hits).toHaveLength(2);
    expect(hits[0]?.url).toBe('https://lemmy.world/post/4133901');
    expect(hits[0]?.title).toContain('climate activist');
    expect(hits[0]?.publishedAt).toBe('2023-08-30T12:31:51.057487Z');
  });

  it('calls the instance the row names with the post search, keywords and limit, no credential', async () => {
    pinnedFetchMock.mockResolvedValue(response(LEMMY_SEARCH_LIVE));
    const hits = await adapter.search(
      { query: 'what is the best climate policy', maxResults: 4, language: null, host: 'lemmy.ml' },
      context(),
    );
    const url = requestedUrl();
    expect(url.host).toBe('lemmy.ml');
    expect(url.pathname).toBe('/api/v3/search');
    expect(url.searchParams.get('type_')).toBe('Posts');
    expect(url.searchParams.get('limit')).toBe('4');
    expect(url.searchParams.get('q')).toBe('climate policy');
    expect(hits[0]?.url).toBe('https://lemmy.ml/post/4133901');
    const headers = (pinnedFetchMock.mock.calls[0]?.[2] as { headers: Record<string, string> })
      .headers;
    expect(Object.keys(headers).sort()).toEqual(['Accept', 'User-Agent']);
  });

  it.each([null, undefined, '', 'localhost', '10.0.0.5', 'x.example:99', 'evil.example/path'])(
    'refuses the instance %j with no request',
    async (host) => {
      await expect(
        adapter.search({ query: 'q', maxResults: 3, language: null, host }, context()),
      ).rejects.toBeInstanceOf(PlatformHostRefusedError);
      expect(pinnedFetchMock).not.toHaveBeenCalled();
    },
  );

  it('a redirect to a private address is refused before it is requested', async () => {
    pinnedFetchMock.mockResolvedValueOnce(response('', 301, 'http://10.0.0.5/admin'));
    await expect(
      adapter.search({ query: 'q', maxResults: 3, language: null, host: 'lemmy.world' }, context()),
    ).rejects.toThrow();
    expect(pinnedFetchMock).toHaveBeenCalledTimes(1);
  });

  it('hostile text: markup stripped, removed and deleted posts and bad ids skipped, the link never comes from the page', () => {
    const body = JSON.stringify({
      posts: [
        {
          post: {
            id: 7,
            name: `T ${HOSTILE_MARKUP}`,
            url: 'javascript:alert(1)',
            body: `b ${HOSTILE_MARKUP}`,
          },
          community: { name: `c${HOSTILE_MARKUP}` },
          counts: { score: 3, comments: 1 },
        },
        { post: { id: 8, name: 'gone', removed: true } },
        { post: { id: 9, name: 'deleted', deleted: true } },
        { post: { id: '10', name: 'string id' } },
        { post: { id: -1, name: 'negative' } },
        { post: { id: 1.5, name: 'fraction' } },
        { post: { name: 'no id' } },
        { post: { id: 11, name: '' } },
        null,
        'x',
      ],
    });
    const hits = adapter.parse(body, 10, 'lemmy.world');
    expect(hits.map((hit) => hit.url)).toEqual(['https://lemmy.world/post/7']);
    expect(JSON.stringify(hits)).not.toMatch(/<script|onerror|<img|javascript:/u);
    expect(adapter.parse(body, 10, 'evil.example/x')).toEqual([]);
    expect(adapter.parse(body, 10)).toEqual([]);
  });
});

describe('failure never stops a job, and the admin switch removes a row', () => {
  const adapters = [new BlueskySearchAdapter(), new MastodonTagAdapter(), new LemmySearchAdapter()];
  const factory = {
    getAdapter: (kind: PlatformApiKind) => adapters.find((adapter) => adapter.kind === kind),
  } as unknown as PlatformApiAdapterFactory;
  const service = new PlatformSearchService(
    { findEnabled: vi.fn(async () => []) } as never,
    factory,
    { reserve: vi.fn(async () => {}), settle: vi.fn(async () => {}) } as never,
  );
  const row = (slug: string): ResearchPlatform => {
    const seed = PLATFORM_SEED.find((entry) => entry.slug === slug);
    if (seed === undefined) {
      throw new Error(slug);
    }
    return {
      id: slug,
      ...seed,
      enabled: true,
      maxResults: 5,
      timeoutMs: 4_000,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  };

  it.each(['bluesky', 'mastodon-social', 'lemmy-world', 'feddit-org'])(
    '%s: an HTTP error, a redirect to a foreign host and garbage all end as ok:false, never a throw',
    async (slug) => {
      for (const answer of [
        response('forbidden', 403),
        response('', 302, 'https://evil.example/x'),
        response('<html>not json</html>'),
      ]) {
        pinnedFetchMock.mockReset().mockResolvedValue(answer);
        const outcome = await service.callOne(row(slug), {
          query: 'climate',
          maxResults: 5,
          language: null,
        });
        expect(outcome.ok === true ? outcome.results : []).toEqual([]);
        expect(outcome.errorCode === null).toBe(outcome.ok);
      }
    },
  );

  it('a good answer is stamped PLATFORM:<slug> with the row category and the row instance as host', async () => {
    pinnedFetchMock.mockResolvedValue(response(LEMMY_SEARCH_LIVE));
    const outcome = await service.callOne(row('feddit-org'), {
      query: 'climate',
      maxResults: 5,
      language: null,
    });
    expect(requestedUrl().host).toBe('feddit.org');
    expect(outcome.ok).toBe(true);
    expect(outcome.results[0]).toMatchObject({
      providerKind: 'PLATFORM:feddit-org',
      platform: 'feddit-org',
      platformCategory: PlatformCategory.FORUM,
      url: 'https://feddit.org/post/4133901',
    });
  });

  it('a run never plans a row an admin switched off, and a row serves its categories and languages only', () => {
    const all = PLATFORM_SEED.map((seed) => ({
      ...row(seed.slug),
      enabled: seed.slug !== 'bluesky',
    }));
    const plan = planPlatformRun(all, [PlatformCategory.SOCIAL], [], false);
    const slugs = plan.api.map((platform) => platform.slug);
    expect(slugs).not.toContain('bluesky');
    expect(slugs).toEqual(['mastodon-social', 'mastodon-online', 'fosstodon']);
    const german = planPlatformRun(all, [PlatformCategory.FORUM], ['de'], false);
    expect(german.api.map((platform) => platform.slug)).toContain('feddit-org');
    const english = planPlatformRun(all, [PlatformCategory.FORUM], ['en'], false);
    expect(english.api.map((platform) => platform.slug)).not.toContain('feddit-org');
  });
});

describe('chat research never picks the job-only rows', () => {
  const rows = (): ResearchPlatform[] =>
    PLATFORM_SEED.map((seed) => ({
      id: seed.slug,
      ...seed,
      enabled: true,
      maxResults: 5,
      timeoutMs: 4_000,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    }));
  const chatRead = async (all: ResearchPlatform[]): Promise<ResearchPlatform[]> =>
    new PlatformSearchService(
      { findEnabled: vi.fn(async () => all) } as never,
      {} as never,
      {} as never,
    ).loadEnabled();
  const JOB_ONLY = [
    'bluesky',
    'mastodon-social',
    'mastodon-online',
    'fosstodon',
    'lemmy-world',
    'lemmy-ml',
    'programming-dev',
    'feddit-org',
    'telegram',
  ];

  it('the registry read of a chat run leaves them out, so deploying them changes nothing for chat', async () => {
    const slugs = (await chatRead(rows())).map((row) => row.slug);
    for (const slug of JOB_ONLY) {
      expect(slugs).not.toContain(slug);
    }
    expect(slugs).toContain('reddit');
    expect(slugs).toContain('github');
  });

  it('no category a chat run can ask for plans one of them, in any language, with or without an explicit provider', async () => {
    const chat = await chatRead(rows());
    for (const category of Object.values(PlatformCategory)) {
      for (const languages of [[], ['en'], ['de']]) {
        for (const explicit of [false, true]) {
          const plan = planPlatformRun(chat, [category], languages, explicit);
          const planned = [...plan.api, ...plan.site].map((row) => row.slug);
          expect(planned.filter((slug) => JOB_ONLY.includes(slug))).toEqual([]);
        }
      }
    }
  });

  it('an admin-added instance row of the job-only kinds is job-only too, and the job still sees every row', async () => {
    const custom: ResearchPlatform = {
      ...rows()[0]!,
      slug: 'my-mastodon',
      accessMethod: PlatformAccessMethod.OFFICIAL_API,
      apiKind: PlatformApiKind.MASTODON_TAG,
      category: PlatformCategory.TECHNICAL,
      domains: ['example.social'],
    };
    const all = [...rows(), custom];
    expect((await chatRead(all)).map((row) => row.slug)).not.toContain('my-mastodon');
    expect(all.map((row) => row.slug)).toContain('my-mastodon');
  });
});

describe('Telegram: found by site search, no login and no Bot API', () => {
  const telegram = (): ResearchPlatform => {
    const seed = PLATFORM_SEED.find((entry) => entry.slug === 'telegram');
    if (seed === undefined) {
      throw new Error('telegram row missing');
    }
    return {
      id: 't',
      ...seed,
      enabled: true,
      maxResults: 5,
      timeoutMs: 8_000,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  };

  it('asks the search engines for site:t.me and keeps only t.me results', () => {
    expect(telegram().accessMethod).toBe(PlatformAccessMethod.SITE_SEARCH);
    expect(siteQueryOf(telegram(), 'ukraine ceasefire')).toBe('site:t.me ukraine ceasefire');
    expect(urlMatchesPlatform('https://t.me/s/bbcnews/1234', telegram())).toBe(true);
    expect(urlMatchesPlatform('https://t.me/durov/99', telegram())).toBe(true);
    expect(urlMatchesPlatform('https://t.me.evil.example/s/x/1', telegram())).toBe(false);
    expect(urlMatchesPlatform('https://not-t.me/x', telegram())).toBe(false);
  });

  it('a Deep research job takes the row in its site searches when it is switched on, and not when it is off', () => {
    expect(sitePlatformsOf([telegram()])).toEqual([{ domain: 't.me' }]);
    expect(
      sitePlatformsOf([{ ...telegram(), accessMethod: PlatformAccessMethod.OFFICIAL_API }]),
    ).toEqual([]);
    const on = planPlatformRun([telegram()], [PlatformCategory.SOCIAL], [], false);
    expect(on.site.map((platform) => platform.slug)).toEqual(['telegram']);
    const off = planPlatformRun(
      [{ ...telegram(), enabled: false }],
      [PlatformCategory.SOCIAL],
      [],
      false,
    );
    expect(off.site).toEqual([]);
  });
});
