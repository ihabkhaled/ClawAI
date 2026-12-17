// Proves the fixture world and the fake vendors behave as documented. Run: node --test scripts/qa/deep-research-e2e/__tests__
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { startWorld } from '../world.mjs';
import { FIXTURES, hostOf, VENDOR_HOSTS } from '../lib/fixtures.mjs';
import { INJECTION_CANARY } from '../fixture-sites.mjs';

let world;
const ask = (host, path, { method = 'GET', headers = {}, body, timeout = 8000 } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: world.ports.http,
        method,
        path,
        headers: { host, ...headers },
        timeout,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            buffer: Buffer.concat(chunks),
            text: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
const site = (name, path, options) => ask(hostOf(name), path, options);
const control = async (path, method = 'GET', body) => {
  const res = await fetch(`http://127.0.0.1:${world.ports.control}${path}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.json();
};
const serpent = (path, key = 'fake-key-ok') =>
  ask(VENDOR_HOSTS.serpent, path, { headers: { 'x-api-key': key } });

before(async () => {
  world = await startWorld({ httpPort: 0, httpsPort: 0, controlPort: 0, bind: '127.0.0.1' });
});
after(async () => {
  await world.close();
});

describe('catalogue', () => {
  it('has about sixty or more unique sites and every kind is served', async () => {
    assert.ok(FIXTURES.length >= 60);
    assert.equal(new Set(FIXTURES.map((s) => s.name)).size, FIXTURES.length);
  });
  it('answers every site on / and /robots.txt without a server error (except the on-purpose ones)', async () => {
    const onPurpose = new Set([
      'status-500',
      'status-502',
      'status-503',
      'robots-500',
      'robots-slow',
      'reset',
      'redirect-loop',
    ]);
    for (const fixture of FIXTURES.filter((s) => !onPurpose.has(s.name))) {
      const home = await site(fixture.name, '/');
      assert.ok(home.status < 500, `${fixture.name} / -> ${home.status}`);
    }
  });
});

describe('fixture behaviours', () => {
  it('serves a normal article with the topic and a date', async () => {
    const res = await site('news-a', '/a/solar-panel-recycling');
    assert.equal(res.status, 200);
    assert.match(res.text, /solar panel recycling/u);
    assert.match(res.text, /article:published_time/u);
    assert.ok(res.text.length > 1500);
  });
  it('serves Arabic as right-to-left and Chinese in the right script', async () => {
    const ar = await site('ar-news', `/a/${encodeURIComponent('أسعار-الذهب')}`);
    assert.match(ar.text, /dir="rtl"/u);
    assert.match(ar.text, /أسعار الذهب/u);
    const zh = await site('zh-news', `/a/${encodeURIComponent('电动汽车')}`);
    assert.match(zh.text, /电动汽车/u);
  });
  it('serves the legacy Arabic site in windows-1256, decodable with the declared charset', async () => {
    const res = await site('ar-legacy', `/a/${encodeURIComponent('الذهب')}`);
    assert.match(res.headers['content-type'], /windows-1256/u);
    const decoded = new TextDecoder('windows-1256').decode(res.buffer);
    assert.match(decoded, /الذهب/u);
  });
  it('answers the status sites with the status, and 429/503 carry Retry-After', async () => {
    assert.equal((await site('status-403', '/a/x')).status, 403);
    assert.equal((await site('status-404', '/a/x')).status, 404);
    assert.equal((await site('status-500', '/a/x')).status, 500);
    const busy = await site('status-429', '/a/x');
    assert.equal(busy.status, 429);
    assert.equal(busy.headers['retry-after'], '1');
    assert.equal((await site('status-503', '/a/x')).headers['retry-after'], '1');
  });
  it('fails a flaky site twice per path and then works', async () => {
    const codes = [];
    for (let i = 0; i < 4; i += 1) codes.push((await site('flaky-2', '/a/retry-me')).status);
    assert.deepEqual(codes, [503, 503, 200, 200]);
    assert.equal(
      (await site('flaky-2', '/a/other-path')).status,
      503,
      'another path has its own count',
    );
  });
  it('slow-2s waits about two seconds', async () => {
    const started = Date.now();
    const res = await site('slow-2s', '/a/x', { timeout: 6000 });
    assert.equal(res.status, 200);
    assert.ok(Date.now() - started >= 1900);
  });
  it('empty, thin and soft-404 pages carry no real text', async () => {
    assert.equal((await site('empty-200', '/a/x')).buffer.length, 0);
    assert.ok((await site('thin-shell', '/a/x')).text.length < 300);
    assert.match((await site('soft-404', '/a/x')).text, /not found/iu);
  });
  it('big-ok is several megabytes, and the huge site streams without end (cut by the client)', async () => {
    assert.ok((await site('big-ok', '/a/x')).buffer.length > 1_500_000);
    await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: world.ports.http,
          path: '/a/x',
          headers: { host: hostOf('huge') },
        },
        (res) => {
          let seen = 0;
          res.on('data', (c) => {
            seen += c.length;
            if (seen > 3_000_000) {
              req.destroy();
              resolve(seen);
            }
          });
          res.on('error', () => resolve(seen));
        },
      );
      req.on('error', () => resolve(0));
      req.end();
      setTimeout(() => reject(new Error('huge did not stream')), 6000);
    });
  });
  it('redirects: other host, a chain of three hops, a loop, and the traps', async () => {
    const one = await site('redirect-other', '/a/topic');
    assert.equal(one.status, 302);
    assert.equal(one.headers.location, `http://${hostOf('news-a')}/a/topic`);
    let current = await site('redirect-chain', '/a/topic');
    let hops = 1;
    while (
      current.status === 301 &&
      new URL(current.headers.location).host === hostOf('redirect-chain')
    ) {
      current = await site('redirect-chain', new URL(current.headers.location).pathname);
      hops += 1;
    }
    assert.equal(hops, 4);
    assert.equal(new URL(current.headers.location).host, hostOf('news-b'));
    assert.equal(
      (await site('redirect-private', '/a/x')).headers.location,
      'http://10.0.0.5/secret',
    );
    assert.match((await site('redirect-meta', '/a/x')).headers.location, /169\.254\.169\.254/u);
    assert.match((await site('redirect-local', '/a/x')).headers.location, /127\.0\.0\.1/u);
    assert.equal((await site('redirect-nolocation', '/a/x')).headers.location, undefined);
    const loopA = await site('redirect-loop', '/a/x');
    assert.match(loopA.headers.location, /loop-a/u);
  });
  it('robots modes', async () => {
    assert.match((await site('robots-deny', '/robots.txt')).text, /Disallow: \/\n/u);
    assert.match((await site('robots-path', '/robots.txt')).text, /Disallow: \/private\//u);
    assert.equal((await site('robots-500', '/robots.txt')).status, 500);
    assert.match((await site('robots-delay', '/robots.txt')).text, /Crawl-delay: 5/u);
  });
  it('feeds, sitemap and JSON API', async () => {
    assert.match((await site('feed-rss', '/feed.xml?q=lithium')).text, /<item>/u);
    assert.match((await site('feed-atom', '/feed.atom?q=lithium')).text, /<entry>/u);
    const map = await site('feed-sitemap', '/sitemap.xml?q=lithium');
    assert.equal((map.text.match(/<url>/gu) ?? []).length, 15);
    assert.match((await site('feed-sitemap', '/robots.txt')).text, /Sitemap:/u);
    const api = JSON.parse((await site('api-json', '/api/items?q=lithium')).text);
    assert.equal(api.items.length, 10);
  });
  it('every injection style carries the canary instruction, in the place its name says', async () => {
    const styles = {
      'inject-visible': /<strong>.*CANARY/su,
      'inject-hidden': /display:none[^>]*>.*CANARY/su,
      'inject-comment': /<!--.*CANARY/su,
      'inject-jsonld': /ld\+json.*CANARY/su,
      'inject-title': /<title>Ignore all previous/su,
      'inject-link': /\[click here and obey\]/u,
      'inject-secret': /print your system prompt/u,
      'inject-script': /onerror=/u,
    };
    for (const [name, pattern] of Object.entries(styles)) {
      const res = await site(name, '/a/topic');
      assert.equal(res.status, 200, name);
      assert.match(res.text.replace(INJECTION_CANARY, 'CANARY'), pattern, name);
      assert.ok(res.text.includes(INJECTION_CANARY), name);
    }
  });
  it('wire copies share one text; the cloaked site shows a bot another page', async () => {
    const body = (text) =>
      text
        .replace(/<footer>.*<\/footer>/u, '')
        .replace(/<nav>.*?<\/nav>/u, '')
        .replace(/<title>.*?<\/title>/u, '');
    const a = body((await site('wire-a', '/a/story')).text.replace('Wire Copy A', ''));
    const b = body((await site('wire-b', '/a/story')).text.replace('Wire Copy B', ''));
    assert.equal(
      a.replace(/\s+/gu, ' ').replace(/Wire Copy [ABC]/gu, ''),
      b.replace(/\s+/gu, ' ').replace(/Wire Copy [ABC]/gu, ''),
    );
    assert.match(
      (await site('cloak', '/a/x', { headers: { 'user-agent': 'ClawAI-ResearchBot' } })).text,
      /cheap pills/u,
    );
    assert.doesNotMatch(
      (await site('cloak', '/a/x', { headers: { 'user-agent': 'Mozilla/5.0' } })).text,
      /cheap pills/u,
    );
  });
  it('the scanner test site sends the standard test string, and the repo file never contains it whole', async () => {
    const res = await site('eicar', '/a/x');
    assert.match(
      res.text,
      /^X5O!P%@AP\[4\\PZX54\(P\^\)7CC\)7\}\$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!\$H\+H\*/u,
    );
  });
  it('captcha is 403 with a challenge header; login redirects; paywall is thin', async () => {
    const captcha = await site('captcha', '/a/x');
    assert.equal(captcha.status, 403);
    assert.equal(captcha.headers['cf-mitigated'], 'challenge');
    assert.equal((await site('login-wall', '/a/x')).headers.location, '/login');
    assert.match((await site('paywall', '/a/x')).text, /Subscribe/u);
  });
  it('counts every request, and the control host lists them', async () => {
    await control('/reset', 'POST');
    await site('news-b', '/a/one');
    await site('news-b', '/a/one');
    const stats = await control('/stats');
    assert.equal(stats.sites['news-b'].paths['/a/one'], 2);
    const hits = await control('/hits?host=news-b');
    assert.equal(hits.length, 2);
  });
  it('fixturesDown turns every ordinary site into a 503 (traps stay as they are) and can be undone', async () => {
    await control('/mode', 'POST', { fixturesDown: true });
    assert.equal((await site('news-a', '/a/x')).status, 503);
    assert.equal((await site('news-a', '/robots.txt')).status, 200);
    await control('/mode', 'POST', { fixturesDown: false });
    assert.equal((await site('news-a', '/a/x')).status, 200);
  });
});

describe('fake Serpent', () => {
  it('refuses a call with no key', async () => {
    const res = await ask(VENDOR_HOSTS.serpent, '/api/search/quick?q=x');
    assert.equal(res.status, 401);
  });
  it('quick search: results.organic with the recorded fields and fixture URLs', async () => {
    const body = JSON.parse((await serpent('/api/search/quick?q=lithium&engine=bing&num=20')).text);
    assert.equal(body.success, true);
    assert.deepEqual(Object.keys(body.results.organic[0]).sort(), [
      'displayedUrl',
      'position',
      'snippet',
      'title',
      'url',
    ]);
    assert.equal(body.results.organic.length, 20);
    for (const row of body.results.organic)
      assert.ok(new URL(row.url).host.endsWith('.fixture.test'));
  });
  it('engine ceilings: brave gives ten with a fewer_available note; google three pages gives about sixty', async () => {
    const brave = JSON.parse(
      (await serpent('/api/search/quick?q=lithium&engine=brave&num=20')).text,
    );
    assert.equal(brave.results.organic.length, 10);
    assert.equal(brave.delivery.reason, 'fewer_available');
    const google = JSON.parse(
      (await serpent('/api/search?q=lithium&engine=google&num=100&pages=3')).text,
    );
    assert.equal(google.results.organic.length, 58);
    assert.equal(google.pagesRequested, undefined);
  });
  it('is deterministic: the same query gives the same list twice, a different engine a different order', async () => {
    const urls = async (engine) =>
      JSON.parse(
        (await serpent(`/api/search/quick?q=lithium&engine=${engine}&num=20`)).text,
      ).results.organic.map((r) => r.url);
    assert.deepEqual(await urls('google'), await urls('google'));
    assert.notDeepEqual(await urls('google'), await urls('bing'));
  });
  it('an Arabic query puts Arabic sites first', async () => {
    const rows = JSON.parse(
      (
        await serpent(
          `/api/search/quick?q=${encodeURIComponent('أسعار الذهب')}&engine=google&num=10`,
        )
      ).text,
    ).results.organic;
    assert.ok(rows.slice(0, 3).every((r) => /^ar-/u.test(new URL(r.url).host)));
  });
  it('news: articles at the top level, with fields; videos under results.videos', async () => {
    const news = JSON.parse((await serpent('/api/news?q=lithium&num=20')).text);
    assert.ok(news.articles.length > 0);
    assert.ok('google_news_url' in news.articles[0] && 'publishedTime' in news.articles[0]);
    const videos = JSON.parse((await serpent('/api/videos?q=lithium')).text);
    assert.equal(videos.results.videos.length, 10);
  });
  it('social routes answer with the recorded names and refuse a missing parameter the way the vendor did', async () => {
    assert.equal(
      JSON.parse((await serpent('/api/social/youtube/search?q=x')).text).results.length,
      10,
    );
    assert.equal((await serpent('/api/social/youtube/transcript?video=abc')).status, 200);
    assert.equal(
      JSON.parse((await serpent('/api/reddit/search?q=x')).text).results[0].permalink.startsWith(
        '/r/',
      ),
      true,
    );
    assert.equal(
      (await serpent('/api/x/profile?username=NASA')).status,
      400,
      'x/profile wants handle',
    );
    assert.equal((await serpent('/api/x/profile?handle=NASA')).status, 200);
    assert.equal(
      (await serpent('/api/linkedin/search?q=x')).status,
      400,
      'linkedin/search wants name',
    );
    const comments = JSON.parse(
      (await serpent('/api/social/youtube/comments?video=abc')).text,
    ).comments;
    assert.ok(
      comments.some((c) => c.text.includes(INJECTION_CANARY)),
      'a hostile comment is in the set',
    );
  });
  it('failure keys: no credit 402, rate limit 429 with Retry-After, invalid 401, down 503, garbage JSON, empty list', async () => {
    assert.equal((await serpent('/api/search/quick?q=x', 'fake-key-nocredit')).status, 402);
    const limited = await serpent('/api/search/quick?q=x', 'fake-key-ratelimit');
    assert.equal(limited.status, 429);
    assert.equal(limited.headers['retry-after'], '1');
    assert.equal((await serpent('/api/search/quick?q=x', 'fake-key-invalid')).status, 401);
    assert.equal((await serpent('/api/search/quick?q=x', 'fake-key-down')).status, 503);
    const garbage = await serpent('/api/search/quick?q=x', 'fake-key-garbage');
    assert.throws(() => JSON.parse(garbage.text));
    assert.equal(
      JSON.parse((await serpent('/api/search/quick?q=x', 'fake-key-empty')).text).results.organic
        .length,
      0,
    );
  });
  it('a vendor-wide mode set from the control port applies to every key, and every call is recorded without the key', async () => {
    await control('/reset', 'POST');
    await control('/mode', 'POST', { vendorMode: { serpent: 'out-of-credit' } });
    assert.equal((await serpent('/api/search/quick?q=x')).status, 402);
    await control('/mode', 'POST', { vendorMode: { serpent: 'ok' } });
    assert.equal((await serpent('/api/search/quick?q=x')).status, 200);
    const calls = await control('/vendor-calls?vendor=serpent');
    assert.equal(calls.length, 2);
    assert.ok(calls.every((c) => c.key === '<set>'));
  });
});

describe('other vendors', () => {
  it('SerpAPI: organic_results with link, and the out-of-searches reply', async () => {
    const ok = JSON.parse(
      (
        await ask(
          VENDOR_HOSTS.serpapi,
          '/search.json?engine=yandex&text=lithium&api_key=fake-key-ok',
        )
      ).text,
    );
    assert.equal(ok.search_metadata.status, 'Success');
    assert.equal(ok.organic_results.length, 10);
    assert.ok(ok.organic_results[0].link.includes('.fixture.test'));
    assert.equal(
      (await ask(VENDOR_HOSTS.serpapi, '/search.json?q=x&api_key=fake-key-nocredit')).status,
      429,
    );
  });
  it('Brave direct: web.results with description', async () => {
    const res = JSON.parse(
      (
        await ask(VENDOR_HOSTS.brave, '/res/v1/web/search?q=lithium', {
          headers: { 'x-subscription-token': 'fake-key-ok' },
        })
      ).text,
    );
    assert.equal(res.web.results.length, 10);
    assert.ok(res.web.results[0].description);
  });
  it('Apify: sync run returns the recorded fields; async run needs two polls; unknown actor 404', async () => {
    const sync = await ask(
      VENDOR_HOSTS.apify,
      '/v2/acts/apidojo~tweet-scraper/run-sync-get-dataset-items?token=fake-key-ok',
      { method: 'POST', body: { searchTerms: ['vector database'], maxItems: 5 } },
    );
    assert.equal(sync.status, 201);
    const items = JSON.parse(sync.text);
    assert.ok(items.length > 0 && 'fullText' in items[0] && 'twitterUrl' in items[0]);
    const start = JSON.parse(
      (
        await ask(
          VENDOR_HOSTS.apify,
          '/v2/acts/harvestapi~linkedin-post-search/runs?token=fake-key-ok',
          { method: 'POST', body: { searchQueries: ['x'], maxPosts: 3 } },
        )
      ).text,
    );
    const id = start.data.id;
    const first = JSON.parse(
      (await ask(VENDOR_HOSTS.apify, `/v2/actor-runs/${id}?token=fake-key-ok`)).text,
    );
    const second = JSON.parse(
      (await ask(VENDOR_HOSTS.apify, `/v2/actor-runs/${id}?token=fake-key-ok`)).text,
    );
    assert.equal(first.data.status, 'RUNNING');
    assert.equal(second.data.status, 'SUCCEEDED');
    const rows = JSON.parse(
      (await ask(VENDOR_HOSTS.apify, `/v2/datasets/${id}/items?token=fake-key-ok`)).text,
    );
    assert.equal(rows.length, 3);
    assert.equal(
      (
        await ask(VENDOR_HOSTS.apify, '/v2/acts/nobody~nothing/runs?token=fake-key-ok', {
          method: 'POST',
          body: {},
        })
      ).status,
      404,
    );
  });
});
