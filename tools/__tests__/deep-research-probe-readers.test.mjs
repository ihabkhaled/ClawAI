// Deep research probe: the extractors, every method (M1, M3 readers, M4) and every verdict, against local fixture sites.
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';

import { classifyAnswer } from '../../scripts/qa/deep-research-catalog/lib/classify.mjs';
import {
  articleFromJsonLd,
  extractJsonLd,
  extractMeta,
  htmlToText,
  parseFeed,
  parseSitemap,
} from '../../scripts/qa/deep-research-catalog/lib/extract.mjs';
import { PoliteClient } from '../../scripts/qa/deep-research-catalog/lib/http-client.mjs';
import { probeSite } from '../../scripts/qa/deep-research-catalog/lib/probe-site.mjs';
import { computeVerdict } from '../../scripts/qa/deep-research-catalog/lib/verdict.mjs';
import { articlePage, fastOptions, html, longText, startSite } from './helpers/probe-fixtures.mjs';

const servers = [];
const host = async (routes) => {
  const started = await startSite(routes);
  servers.push(started);
  return started;
};
after(async () => {
  await Promise.all(servers.map((server) => server.close()));
});

const NO_ROBOTS = { '/robots.txt': { status: 404 } };
const probe = async (target, siteExtra = {}, overrides = {}) => {
  const options = fastOptions(overrides);
  const rows = await probeSite(target.site(siteExtra), {
    client: new PoliteClient(options),
    options,
  });
  return { rows, verdict: rows.at(-1), probes: rows.filter((row) => row.kind === 'probe') };
};
const jsonRoute = (body) => ({ type: 'application/json', body: JSON.stringify(body) });
const findRow = (probes, method, route, what) =>
  probes.find(
    (row) =>
      row.method === method && row.route === route && (what === undefined || row.what === what),
  );

const NEWSROOM = {
  ...NO_ROBOTS,
  '/': {
    body: html(
      'Harbour News',
      `<main><h1>Harbour News</h1><p>${longText(400)}</p><a href="/2026/12/harbour-plan-approved-by-council">Harbour plan approved by the council</a><a href="/about">About</a><form action="/search" method="get"><input name="q" type="text"></form></main>`,
    ),
  },
  '/2026/12/harbour-plan-approved-by-council': { body: articlePage('Harbour plan approved', 900) },
  '/search?q=news': { body: html('Search', `<main><p>${longText(500)}</p></main>`) },
};

describe('extractors', () => {
  test('page text drops scripts, styles, menus and footers and decodes entities', () => {
    const text = htmlToText(
      '<html><head><title>T</title><style>p{}</style></head><body><nav>Menu</nav><script>alert(1)</script><main><p>Fish &amp; chips&nbsp;cost &#163;5</p></main><footer>Foot</footer></body></html>',
    );
    assert.match(text, /Fish & chips cost £5/u);
    assert.doesNotMatch(text, /alert|Menu|Foot|p\{\}/u);
  });

  test('hostile markup cannot make a scan slow', () => {
    const started = Date.now();
    htmlToText(`<script ${'<script '.repeat(200_000)}`);
    htmlToText('<a href="x'.repeat(150_000));
    htmlToText('<article>'.repeat(100_000));
    extractMeta('<meta '.repeat(200_000));
    assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
  });

  test('RSS, Atom, sitemap and JSON-LD are read; broken input gives null or nothing', () => {
    const rss = parseFeed(
      '<rss><channel><item><title>A</title><link>https://e.org/a</link><description><![CDATA[<p>Body text</p>]]></description><pubDate>Mon</pubDate></item></channel></rss>',
    );
    assert.equal(rss.kind, 'rss');
    assert.deepEqual(
      [rss.items[0].title, rss.items[0].link, rss.items[0].textChars],
      ['A', 'https://e.org/a', 9],
    );
    const atom = parseFeed(
      '<feed><entry><title>B</title><link rel="alternate" href="https://e.org/b"/><content type="html">&lt;p&gt;Hello there&lt;/p&gt;</content></entry></feed>',
    );
    assert.equal(atom.items[0].link, 'https://e.org/b');
    assert.equal(atom.items[0].textChars, 11);
    assert.equal(parseFeed('<html></html>'), null);
    const map = parseSitemap(
      '<urlset><url><loc>https://e.org/1</loc><news:news><news:title>Big story</news:title></news:news></url></urlset>',
    );
    assert.deepEqual([map.kind, map.urls.length, map.newsTitles], ['urlset', 1, ['Big story']]);
    assert.equal(parseSitemap('nope'), null);
    const article = articleFromJsonLd(
      extractJsonLd(
        '<script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","headline":"H","articleBody":"abcdef"}]}</script><script type="application/ld+json">{broken</script>',
      ),
    );
    assert.deepEqual([article.headline, article.bodyChars], ['H', 6]);
  });
});

describe('page text: regressions found by the first probe waves', () => {
  const body = longText(400);
  const answer = (page, extra = {}) => ({
    status: 200,
    contentType: 'text/html',
    body: page,
    error: null,
    ...extra,
  });

  test('dropping <head> does not eat <header> and the rest of the page', () => {
    const text = htmlToText(
      `<html><head><title>T</title></head><body><header>Site name</header><div><p>${body}</p></div></body></html>`,
    );
    assert.ok(text.includes('council met on Tuesday'), 'the paragraph after <header> is kept');
    assert.doesNotMatch(text, /Site name/u);
  });

  test('a page whose whole body sits in one <form> is read', () => {
    const text = htmlToText(
      `<html><body><form method="post" id="aspnetForm"><div><p>${body}</p></div></form></body></html>`,
    );
    assert.ok(text.includes('council met on Tuesday'));
  });

  test('one small <article> card does not hide the rest of the page', () => {
    const text = htmlToText(
      `<html><body><article>Card title</article><div><p>${body}</p></div></body></html>`,
    );
    assert.ok(text.includes('council met on Tuesday'));
  });

  test('a page that really is thin stays thin: menus, a form with only a search box, one short line', () => {
    const thin =
      '<html><head><title>Shell</title></head><body><nav>Home News Sport</nav><header>Logo</header><form><label>Search</label><input name="q"></form><p>Loading...</p><footer>Copyright</footer></body></html>';
    const result = classifyAnswer(answer(thin), 200);
    assert.equal(result.outcome, 'THIN');
    assert.equal(result.reason, 'thin_page');
    assert.ok(result.textChars < 60, String(result.textChars));
  });

  test('an unterminated tag only loses itself, and a flood of them stays fast', () => {
    assert.ok(htmlToText(`<body><nav><p>${body}</p></body>`).includes('council met'));
    const started = Date.now();
    htmlToText(`<body>${'<nav '.repeat(200_000)}</body>`);
    htmlToText(`<body>${'<header '.repeat(200_000)}`);
    assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
  });

  test('a body cut at the size cap that is still thin says so, instead of "thin_page"', () => {
    const cut = classifyAnswer(
      answer('<html><body><script>' + 'x'.repeat(100), { truncated: true }),
      200,
    );
    assert.deepEqual([cut.outcome, cut.reason], ['THIN', 'body_over_size_cap']);
    assert.equal(
      classifyAnswer(answer('<html><body><p>hi</p></body></html>'), 200).reason,
      'thin_page',
    );
    assert.equal(
      classifyAnswer(answer(`<body><p>${body}</p>`, { truncated: true }), 200).outcome,
      'READ',
    );
  });
});

describe('M1, M4 and the three URLs', () => {
  test('a normal news site reads on all three URLs: READ_LIVE, robots recorded, three-page crawl', async () => {
    const target = await host(NEWSROOM);
    const { verdict, probes } = await probe(target);
    assert.equal(verdict.verdict, 'READ_LIVE');
    assert.deepEqual(verdict.readSlots, { home: true, article: true, search: true });
    for (const slot of ['home', 'article', 'search']) {
      const row = findRow(probes, 'M1', 'plain', slot);
      assert.ok(row, slot);
      assert.equal(row.outcome, 'READ');
      assert.equal(row.robots, 'ALLOWED');
      assert.equal(row.httpStatus, 200);
    }
    assert.equal(findRow(probes, 'M1', 'plain', 'article').found, 'home-link');
    assert.equal(findRow(probes, 'M1', 'plain', 'search').found, 'home-form');
    assert.equal(probes.filter((row) => row.method === 'M4').length, 3);
    assert.equal(verdict.crawl.total, 3);
  });

  test('catalogue sample URLs are used instead of discovery', async () => {
    const target = await host({ ...NEWSROOM, '/the-one': { body: articlePage('Chosen', 700) } });
    const { probes } = await probe(target, { sampleUrls: { article: `${target.origin}/the-one` } });
    assert.equal(findRow(probes, 'M1', 'plain', 'article').found, 'catalogue');
  });

  test('only two of three URLs reading is enough; one is not', async () => {
    const two = await host({
      ...NEWSROOM,
      '/search?q=news': { body: html('Search', '<p>none</p>') },
    });
    assert.equal((await probe(two)).verdict.verdict, 'READ_LIVE');
    const one = await host({
      ...NO_ROBOTS,
      '/': { body: html('Lone', `<p>${longText(500)}</p>`) },
    });
    const { verdict } = await probe(one);
    assert.equal(verdict.verdict, 'METADATA_ONLY');
    assert.equal(verdict.reason, 'one_url_readable');
  });
});

describe('verdicts for blocked, dead, thin and archived sites', () => {
  test('403 on the home page: BLOCKED, and nothing else on the site is requested', async () => {
    const target = await host({ ...NO_ROBOTS, '/': { status: 403, body: 'Forbidden' } });
    const { verdict } = await probe(target);
    assert.deepEqual([verdict.verdict, verdict.reason], ['BLOCKED', 'forbidden']);
    assert.deepEqual(target.pathsHit().sort(), ['/', '/robots.txt']);
  });

  test('a challenge page that answers 200 is BLOCKED, not read', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': {
        body: html(
          'Just a moment...',
          '<p>Checking your browser before accessing the site. Enable JavaScript and cookies to continue.</p>',
        ),
      },
    });
    const { verdict } = await probe(target);
    assert.deepEqual([verdict.verdict, verdict.reason], ['BLOCKED', 'challenge_page']);
  });

  test('a long article that mentions a captcha is still read', async () => {
    const target = await host({
      ...NEWSROOM,
      '/': {
        body: html(
          'Essay',
          `<main><p>${longText(6000)} We discuss captcha and hcaptcha design at length.</p><a href="/2026/12/harbour-plan-approved-by-council">Harbour plan approved by the council</a></main>`,
        ),
      },
    });
    assert.equal((await probe(target)).verdict.verdict, 'READ_LIVE');
  });

  test('robots.txt closing the whole site is BLOCKED with the reason, and no page is requested', async () => {
    const target = await host({
      '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /' },
      '/': { body: articlePage('Closed') },
    });
    const { verdict } = await probe(target);
    assert.deepEqual([verdict.verdict, verdict.reason], ['BLOCKED', 'robots_disallowed']);
    assert.ok(!target.pathsHit().includes('/'));
  });

  test('a 404 home page and a closed port are DEAD', async () => {
    const missing = await host({ ...NO_ROBOTS });
    assert.deepEqual(
      [(await probe(missing)).verdict.verdict, (await probe(missing)).verdict.reason],
      ['DEAD', 'http_404'],
    );
    const gone = await host({});
    const closedSite = gone.site();
    await gone.close();
    const { verdict } = await probe({ site: () => closedSite });
    assert.equal(verdict.verdict, 'DEAD');
    assert.equal(verdict.reason, 'econnrefused');
  });

  test('a page with a title and no text is METADATA_ONLY', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': {
        body: html(
          'A JavaScript shell',
          '<div id="app"></div>',
          '<meta property="og:title" content="Shell">',
        ),
      },
    });
    const { verdict } = await probe(target);
    assert.equal(verdict.verdict, 'METADATA_ONLY');
  });

  test('an empty page with nothing at all is DEAD with a reason', async () => {
    const target = await host({ ...NO_ROBOTS, '/': { body: '' } });
    assert.equal((await probe(target)).verdict.verdict, 'DEAD');
  });

  test('the verdict function: archived copy, snippet-only and mixed routes', () => {
    assert.equal(
      computeVerdict(
        [{ kind: 'probe', method: 'M2', route: 'fetch-route', outcome: 'ARCHIVED', reads: [] }],
        { outcome: 'BLOCKED' },
      ).verdict,
      'ARCHIVED',
    );
    assert.equal(
      computeVerdict(
        [
          {
            kind: 'probe',
            method: 'M5',
            route: 'engine:x',
            outcome: 'READ',
            snippet: true,
            reads: [],
          },
        ],
        { outcome: 'BLOCKED', reason: 'forbidden' },
      ).verdict,
      'SNIPPET_ONLY',
    );
    const mixed = computeVerdict(
      [
        { kind: 'probe', method: 'M1', route: 'plain', reads: ['home'], class: 'LIVE' },
        { kind: 'probe', method: 'M3', route: 'rss', reads: ['article'], class: 'FEED' },
      ],
      { outcome: 'READ' },
    );
    assert.deepEqual([mixed.verdict, mixed.reason], ['READ_LIVE', 'mixed_routes']);
    assert.equal(computeVerdict([], { outcome: 'DEAD', reason: 'enotfound' }).verdict, 'DEAD');
  });
});

describe('M3 protocol readers', () => {
  test('RSS discovered from the home page: a shell site reads as READ_FEED', async () => {
    const items = [1, 2, 3]
      .map(
        (n) =>
          `<item><title>Story ${n}</title><link>http://x/${n}</link><description>${longText(300)}</description></item>`,
      )
      .join('');
    const target = await host({
      ...NO_ROBOTS,
      '/': {
        body: html(
          'Shell',
          '<div id="app"></div>',
          '<link rel="alternate" type="application/rss+xml" href="/rss/all.xml">',
        ),
      },
      '/rss/all.xml': {
        type: 'application/rss+xml',
        body: `<rss version="2.0"><channel>${items}</channel></rss>`,
      },
    });
    const { verdict, probes } = await probe(target);
    assert.equal(verdict.verdict, 'READ_FEED');
    assert.equal(findRow(probes, 'M3', 'rss', 'feed').found, 'home-link');
  });

  test('with no declared feed, only a few common paths are tried', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': { body: html('Plain', `<p>${longText(500)}</p>`) },
    });
    await probe(target);
    const guesses = target
      .pathsHit()
      .filter((path) => ['/feed', '/rss', '/feed.xml', '/rss.xml', '/atom.xml'].includes(path));
    assert.ok(guesses.length <= 3, guesses.join());
  });

  test('WordPress REST: listing, article text and search make READ_API on a thin site', async () => {
    const post = [
      {
        link: 'x',
        title: { rendered: 'T' },
        excerpt: { rendered: '<p>e</p>' },
        content: { rendered: `<p>${longText(500)}</p>` },
      },
    ];
    const target = await host({
      ...NO_ROBOTS,
      '/': { body: html('WP', '<div></div>', '<link rel="https://api.w.org/" href="/wp-json/">') },
      '/wp-json/wp/v2/posts?per_page=3&_fields=link,title,excerpt,content': jsonRoute(post),
      '/wp-json/wp/v2/posts?search=news&per_page=3&_fields=link,title,excerpt,content':
        jsonRoute(post),
    });
    const { verdict, probes } = await probe(target);
    assert.equal(verdict.verdict, 'READ_API');
    assert.deepEqual(verdict.readSlots, { home: true, article: true, search: true });
    assert.ok(findRow(probes, 'M3', 'wp-rest', 'search'));
  });

  test('Discourse JSON: latest, one topic and search', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': { body: html('Forum', '<div data-discourse-setup="1"></div>') },
      '/latest.json': jsonRoute({
        topic_list: {
          topics: [1, 2, 3].map((id) => ({
            id,
            fancy_title: `Topic number ${id} about the harbour and its many problems and also more words`,
          })),
        },
      }),
      '/t/1.json': jsonRoute({ post_stream: { posts: [{ cooked: `<p>${longText(400)}</p>` }] } }),
      '/search.json?q=news': jsonRoute({ posts: [{ blurb: longText(250) }] }),
    });
    const { verdict } = await probe(target, { sourceType: 'forum' });
    assert.equal(verdict.verdict, 'READ_API');
    assert.deepEqual(verdict.readSlots, { home: true, article: true, search: true });
  });

  test('ActivityPub servers are found through nodeinfo and read through their public timelines', async () => {
    const statuses = [1, 2, 3].map((n) => ({ content: `<p>Post ${n}: ${longText(120)}</p>` }));
    const target = await host({
      ...NO_ROBOTS,
      '/': { body: html('Instance', '<div id="app"></div>') },
      '/.well-known/nodeinfo': jsonRoute({ links: [{ href: '/nodeinfo/2.0' }] }),
      '/nodeinfo/2.0': jsonRoute({ software: { name: 'Mastodon' } }),
      '/api/v1/timelines/public?local=true&limit=5': jsonRoute(statuses),
      '/api/v1/timelines/tag/news?limit=5': jsonRoute(statuses),
    });
    const { verdict, probes } = await probe(target, { sourceType: 'social' });
    assert.equal(verdict.verdict, 'READ_API');
    assert.equal(findRow(probes, 'M3', 'activitypub', 'nodeinfo').outcome, 'READ');
  });

  test('Lemmy and PeerTube are read through their own APIs', async () => {
    const lemmy = await host({
      ...NO_ROBOTS,
      '/': { body: html('L', '<div></div>') },
      '/.well-known/nodeinfo': jsonRoute({ links: [{ href: '/ni' }] }),
      '/ni': jsonRoute({ software: { name: 'lemmy' } }),
      '/api/v3/post/list?limit=5&sort=New': jsonRoute({
        posts: [1, 2].map((n) => ({ post: { name: `Post ${n}`, body: longText(150) } })),
      }),
      '/api/v3/search?q=news&type_=Posts&limit=5': jsonRoute({
        posts: [1, 2].map((n) => ({ post: { name: `Hit ${n}`, body: longText(150) } })),
      }),
    });
    assert.equal((await probe(lemmy, { sourceType: 'forum' })).verdict.verdict, 'READ_API');
    const peertube = await host({
      ...NO_ROBOTS,
      '/': { body: html('P', '<div></div>') },
      '/.well-known/nodeinfo': jsonRoute({ links: [{ href: '/ni' }] }),
      '/ni': jsonRoute({ software: { name: 'peertube' } }),
      '/api/v1/videos?count=5&sort=-publishedAt': jsonRoute({
        data: [1, 2].map((n) => ({ name: `Video ${n}`, description: longText(150) })),
      }),
      '/api/v1/search/videos?search=news&count=5': jsonRoute({
        data: [1, 2].map((n) => ({ name: `Found ${n}`, description: longText(150) })),
      }),
    });
    assert.equal((await probe(peertube, { sourceType: 'video' })).verdict.verdict, 'READ_API');
  });

  test('AT Protocol through its public API address', async () => {
    const feed = {
      feed: [1, 2, 3].map((n) => ({ post: { record: { text: `Skeet ${n}: ${longText(100)}` } } })),
    };
    const api = await host({
      '/xrpc/app.bsky.feed.getAuthorFeed?actor=bsky.app&limit=5': jsonRoute(feed),
      '/xrpc/app.bsky.feed.searchPosts?q=news&limit=5': jsonRoute({
        posts: feed.feed.map((entry) => entry.post),
      }),
    });
    const site = await host({ ...NO_ROBOTS, '/': { body: html('Social', '<div></div>') } });
    const { verdict } = await probe(
      site,
      { protocols: ['atproto'], sourceType: 'social' },
      { atprotoApi: `${api.origin}/xrpc` },
    );
    assert.equal(verdict.verdict, 'READ_API');
  });

  test('sitemap and news sitemap: counted as evidence, and the sitemap supplies the article when the home page has no links', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': { body: html('Sparse', `<p>${longText(500)}</p>`) },
      '/sitemap.xml': (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/xml' });
        res.end(
          `<urlset><url><loc>http://${req.headers.host}/news/one-story</loc><news:news><news:title>One story</news:title></news:news></url></urlset>`,
        );
      },
      '/news/one-story': { body: articlePage('One story', 700) },
    });
    const { probes } = await probe(target);
    const row = findRow(probes, 'M3', 'news-sitemap', 'sitemap');
    assert.equal(row.outcome, 'READ');
    assert.equal(findRow(probes, 'M1', 'plain', 'article').found, 'sitemap');
  });

  test('JSON-LD article text reads an article whose page is a shell', async () => {
    const ld = JSON.stringify({
      '@type': 'NewsArticle',
      headline: 'H',
      articleBody: longText(500),
    });
    const target = await host({
      ...NO_ROBOTS,
      '/': {
        body: html(
          'Home',
          `<p>${longText(500)}</p><a href="/posts/the-long-article-title">The long article title in full</a>`,
        ),
      },
      '/posts/the-long-article-title': {
        body: html(
          'Shell',
          '<div id="app"></div>',
          `<script type="application/ld+json">${ld}</script>`,
        ),
      },
    });
    const { probes } = await probe(target);
    const row = findRow(probes, 'M3', 'json-ld');
    assert.deepEqual(row.reads, ['article']);
  });

  test('oEmbed discovery gives preview evidence, not article text', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': {
        body: html(
          'Video site',
          '<div></div>',
          '<link rel="alternate" type="application/json+oembed" href="/oembed?url=home">',
        ),
      },
      '/oembed?url=home': jsonRoute({
        title: 'A video',
        author_name: 'A person',
        html: '<iframe></iframe>',
      }),
    });
    const { verdict, probes } = await probe(target);
    assert.equal(findRow(probes, 'M3', 'oembed').evidence, true);
    assert.equal(verdict.verdict, 'METADATA_ONLY');
  });

  test('a page that is not JSON or XML where a protocol answer was expected is recorded as such, never as a read', async () => {
    const target = await host({
      ...NO_ROBOTS,
      '/': { body: html('WP', '<div></div>', '<link rel="https://api.w.org/" href="/wp-json/">') },
      '/wp-json/wp/v2/posts?per_page=3&_fields=link,title,excerpt,content': {
        body: '<html>login</html>',
      },
    });
    const { probes } = await probe(target);
    assert.deepEqual(findRow(probes, 'M3', 'wp-rest', 'listing').reads, []);
  });
});
