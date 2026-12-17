// Deep research probe: the safety and politeness rules of the HTTP client (scripts/qa/deep-research-catalog/lib).
// Real HTTP servers on 127.0.0.1 stand in for sites; a test passes the local-host allowance only where it needs a reachable site.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { after, describe, test } from 'node:test';

import {
  assertPublicHostName,
  guardedLookup,
  isPrivateAddress,
} from '../../scripts/qa/deep-research-catalog/lib/address-guard.mjs';
import {
  PRODUCT_USER_AGENT,
  PoliteClient,
} from '../../scripts/qa/deep-research-catalog/lib/http-client.mjs';
import {
  parseRobots,
  robotsCrawlDelaySeconds,
  robotsVerdict,
} from '../../scripts/qa/deep-research-catalog/lib/robots.mjs';
import { fastOptions, longText, startSite } from './helpers/probe-fixtures.mjs';

const servers = [];
const site = async (routes) => {
  const started = await startSite(routes);
  servers.push(started);
  return started;
};
after(async () => {
  await Promise.all(servers.map((server) => server.close()));
});

describe('address guard', () => {
  test('private, loopback, link-local, reserved and mapped addresses are refused', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '198.18.0.1',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:10.0.0.1',
      '64:ff9b::a00:1',
      '2002:7f00:1::',
      '2001:db8::1',
      'not-an-ip',
    ]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
  });

  test('public addresses pass', () => {
    for (const ip of [
      '8.8.8.8',
      '1.1.1.1',
      '93.184.216.34',
      '172.32.0.1',
      '2606:4700:4700::1111',
      '2a00:1450:4001::200e',
      '::ffff:8.8.8.8',
    ]) {
      assert.equal(isPrivateAddress(ip), false, ip);
    }
  });

  test('local names and literal private addresses are refused before any lookup', () => {
    for (const name of [
      'localhost',
      'printer.local',
      'db.internal',
      '127.0.0.1',
      '[::1]',
      '10.0.0.5',
      '',
    ]) {
      assert.throws(
        () => assertPublicHostName(name),
        (error) => error.code === 'EPRIVATE',
        name,
      );
    }
    assert.doesNotThrow(() => assertPublicHostName('example.org'));
  });

  test('a name that resolves to a private address is refused at connect time', async () => {
    const error = await new Promise((resolve) =>
      guardedLookup('localhost', {}, (lookupError) => resolve(lookupError)),
    );
    assert.equal(error?.code, 'EPRIVATE');
  });
});

describe('what the client refuses to request', () => {
  test('private and local targets, odd schemes, credentials and odd ports never reach the network', async () => {
    const target = await site({ '/': { body: 'hit' } });
    const client = new PoliteClient(fastOptions({ allowLocalForTests: false }));
    for (const url of [
      target.origin,
      `http://localhost:${target.port}/`,
      'http://[::1]/',
      'http://169.254.169.254/latest/meta-data/',
      'ftp://example.org/',
      'file:///etc/passwd',
      'http://user:pass@example.org/',
      'https://example.org:22/',
      'not a url',
    ]) {
      const result = await client.get(url);
      assert.notEqual(result.error, null, url);
      assert.ok(
        ['EPRIVATE', 'BAD_URL'].includes(result.error.code),
        `${url} -> ${result.error.code}`,
      );
    }
    assert.equal(target.hits.length, 0);
    assert.equal(client.requestCount, 0);
  });

  test('a redirect to a private address is refused on the hop, and the redirect target is never requested', async () => {
    const inside = await site({
      '/secret': { body: 'internal data' },
      '/robots.txt': { status: 404 },
    });
    const outside = await site({
      '/robots.txt': { status: 404 },
      '/go': { status: 302, headers: { Location: `${inside.origin}/secret` } },
    });
    const client = new PoliteClient(
      fastOptions({ allowLocalForTests: false, allowedLocalHosts: [outside.host] }),
    );
    const result = await client.get(`${outside.origin}/go`);
    assert.ok(
      ['EPRIVATE', 'BAD_URL'].includes(result.error?.code),
      'the hop to a local address is refused',
    );
    assert.equal(inside.hits.length, 0);
  });

  test('a redirect loop ends after the redirect cap', async () => {
    const loop = await site({
      '/robots.txt': { status: 404 },
      '/a': { status: 302, headers: { Location: '/b' } },
      '/b': { status: 302, headers: { Location: '/a' } },
    });
    const result = await new PoliteClient(fastOptions({ maxRedirects: 3 })).get(`${loop.origin}/a`);
    assert.equal(result.error?.code, 'TOO_MANY_REDIRECTS');
  });

  test('a redirect to a path robots.txt forbids is not followed', async () => {
    const guarded = await site({
      '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nDisallow: /private/' },
      '/start': { status: 301, headers: { Location: '/private/page' } },
      '/private/page': { body: 'secret' },
    });
    const result = await new PoliteClient(fastOptions()).get(`${guarded.origin}/start`);
    assert.equal(result.error?.code, 'ROBOTS_DISALLOWED');
    assert.ok(!guarded.pathsHit().includes('/private/page'));
  });
});

describe('response limits', () => {
  test('a body over the cap is cut at the cap and flagged', async () => {
    const big = await site({
      '/robots.txt': { status: 404 },
      '/big': { body: 'x'.repeat(2_000_000) },
    });
    const result = await new PoliteClient(fastOptions({ maxBytes: 100_000 })).get(
      `${big.origin}/big`,
    );
    assert.equal(result.truncated, true);
    assert.ok(result.bytes <= 100_000);
    assert.ok(result.body.length <= 100_000);
  });

  test('a compressed body is capped after it is expanded', async () => {
    const bomb = gzipSync(Buffer.alloc(20_000_000, 97));
    const small = await site({
      '/robots.txt': { status: 404 },
      '/bomb': (req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
        res.end(bomb);
      },
    });
    const result = await new PoliteClient(fastOptions({ maxBytes: 50_000 })).get(
      `${small.origin}/bomb`,
    );
    assert.equal(result.truncated, true);
    assert.ok(result.bytes <= 50_000);
  });

  test('a server that never answers ends at the timeout, and the host is not asked again', async () => {
    const silent = await site({ '/robots.txt': { status: 404 }, '/slow': () => {} });
    const client = new PoliteClient(fastOptions({ timeoutMs: 300 }));
    const first = await client.get(`${silent.origin}/slow`);
    assert.equal(first.error?.code, 'TIMEOUT');
    const before = silent.hits.length;
    const second = await client.get(`${silent.origin}/other`);
    assert.equal(second.error?.code, 'TIMEOUT');
    assert.equal(silent.hits.length, before);
  });

  test('images and other binary bodies are not read', async () => {
    const media = await site({
      '/robots.txt': { status: 404 },
      '/pic': { type: 'image/png', body: 'x'.repeat(10_000) },
    });
    const result = await new PoliteClient(fastOptions()).get(`${media.origin}/pic`);
    assert.equal(result.body, '');
    assert.equal(result.bodySkipped, true);
  });
});

describe('politeness', () => {
  test('every request carries the product bot name', async () => {
    const target = await site({ '/robots.txt': { status: 404 }, '/': { body: 'ok' } });
    await new PoliteClient(fastOptions()).get(`${target.origin}/`);
    assert.equal(PRODUCT_USER_AGENT, 'ClawAI-ResearchBot/1.0');
    assert.ok(target.hits.length >= 2);
    assert.ok(target.hits.every((hit) => hit.ua === PRODUCT_USER_AGENT));
  });

  test('one request at a time per host, with the delay between them', async () => {
    const target = await site({
      '/robots.txt': { status: 404 },
      '/p': (req, res) => {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('ok');
        }, 20);
      },
    });
    const client = new PoliteClient(fastOptions({ hostDelayMs: 80 }));
    await Promise.all([1, 2, 3, 4].map((n) => client.get(`${target.origin}/p?n=${n}`)));
    assert.equal(target.live.maxInFlight, 1);
    const times = target.hits.filter((hit) => hit.path.startsWith('/p')).map((hit) => hit.at);
    for (let index = 1; index < times.length; index += 1) {
      assert.ok(times[index] - times[index - 1] >= 70, `gap ${times[index] - times[index - 1]} ms`);
    }
  });

  test('the global cap holds across hosts', async () => {
    const shared = { inFlight: 0, max: 0 };
    const handler = (req, res) => {
      shared.inFlight += 1;
      shared.max = Math.max(shared.max, shared.inFlight);
      setTimeout(() => {
        shared.inFlight -= 1;
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('ok');
      }, 60);
    };
    const hosts = await Promise.all(
      [1, 2, 3, 4, 5].map(() => site({ '/robots.txt': { status: 404 }, '/p': handler })),
    );
    const client = new PoliteClient(fastOptions({ concurrency: 2 }));
    await Promise.all(hosts.map((host) => client.get(`${host.origin}/p`)));
    assert.equal(shared.max, 2);
  });

  test('a Crawl-delay in robots.txt widens the pause, up to the cap', async () => {
    const target = await site({
      '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nCrawl-delay: 0.2' },
      '/p': { body: 'ok' },
    });
    const client = new PoliteClient(fastOptions({ hostDelayMs: 10 }));
    await client.get(`${target.origin}/p?a=1`);
    await client.get(`${target.origin}/p?a=2`);
    const [first, second] = target.hits
      .filter((hit) => hit.path.startsWith('/p'))
      .map((hit) => hit.at);
    assert.ok(second - first >= 180, `gap ${second - first} ms`);
  });
});

describe('blocks are results, never obstacles to route around', () => {
  test('a 429 stops the host: no retry and no later request', async () => {
    const limited = await site({ '/robots.txt': { status: 404 }, '/a': { status: 429 } });
    const client = new PoliteClient(fastOptions());
    const first = await client.get(`${limited.origin}/a`);
    assert.equal(first.status, 429);
    const second = await client.get(`${limited.origin}/b`);
    assert.equal(second.error?.code, 'HOST_BLOCKED');
    assert.equal(limited.hits.filter((hit) => hit.path === '/a').length, 1);
    assert.ok(!limited.pathsHit().includes('/b'));
  });

  test('a 403 is answered once and never retried', async () => {
    const wall = await site({
      '/robots.txt': { status: 404 },
      '/': { status: 403, body: 'Forbidden' },
    });
    const result = await new PoliteClient(fastOptions()).get(`${wall.origin}/`);
    assert.equal(result.status, 403);
    assert.equal(wall.hits.filter((hit) => hit.path === '/').length, 1);
  });

  test('robots.txt that answers 403 blocks the whole host without asking for a page', async () => {
    const wall = await site({ '/robots.txt': { status: 403 }, '/': { body: 'page' } });
    const result = await new PoliteClient(fastOptions()).get(`${wall.origin}/`);
    assert.equal(result.error?.code, 'HOST_BLOCKED');
    assert.ok(!wall.pathsHit().includes('/'));
  });

  test('robots.txt that answers 500 is treated as a full disallow; 404 means allowed', async () => {
    const broken = await site({ '/robots.txt': { status: 500 }, '/': { body: 'page' } });
    assert.equal(
      (await new PoliteClient(fastOptions()).get(`${broken.origin}/`)).error?.code,
      'ROBOTS_UNREACHABLE',
    );
    assert.ok(!broken.pathsHit().includes('/'));
    const open = await site({ '/robots.txt': { status: 404 }, '/': { body: 'page' } });
    assert.equal((await new PoliteClient(fastOptions()).get(`${open.origin}/`)).status, 200);
  });

  test('a disallowed path is not requested', async () => {
    const closed = await site({
      '/robots.txt': { type: 'text/plain', body: 'User-agent: ClawAI-ResearchBot\nDisallow: /' },
      '/': { body: 'page' },
    });
    const result = await new PoliteClient(fastOptions()).get(`${closed.origin}/`);
    assert.equal(result.error?.code, 'ROBOTS_DISALLOWED');
    assert.ok(!closed.pathsHit().includes('/'));
  });
});

describe('robots.txt reader', () => {
  const verdict = (text, path, agent = 'ClawAI-ResearchBot') =>
    robotsVerdict(parseRobots(text), agent, path).allowed;

  test('longest match wins, Allow wins a tie, wildcards and $ work', () => {
    const text =
      'User-agent: *\nDisallow: /a/\nAllow: /a/open/\nDisallow: /*.pdf$\nDisallow: /tie\nAllow: /tie';
    assert.equal(verdict(text, '/a/x'), false);
    assert.equal(verdict(text, '/a/open/x'), true);
    assert.equal(verdict(text, '/files/report.pdf'), false);
    assert.equal(verdict(text, '/files/report.pdf?x=1'), true);
    assert.equal(verdict(text, '/tie'), true);
    assert.equal(verdict(text, '/free'), true);
  });

  test('a group naming our bot beats the wildcard group; consecutive User-agent lines share rules', () => {
    const text =
      'User-agent: *\nDisallow: /\n\nUser-agent: otherbot\nUser-agent: ClawAI-ResearchBot\nDisallow: /nope/';
    assert.equal(verdict(text, '/fine'), true);
    assert.equal(verdict(text, '/nope/x'), false);
    assert.equal(verdict(text, '/fine', 'someone-else'), false);
  });

  test('crawl delay and sitemap lines are read, comments ignored', () => {
    const parsed = parseRobots(
      '# note\nUser-agent: *\nCrawl-delay: 4 # slow\nSitemap: https://example.org/sitemap.xml\nDisallow:\n',
    );
    assert.equal(robotsCrawlDelaySeconds(parsed, 'ClawAI-ResearchBot'), 4);
    assert.deepEqual(parsed.sitemaps, ['https://example.org/sitemap.xml']);
    assert.equal(robotsVerdict(parsed, 'ClawAI-ResearchBot', '/x').allowed, true);
  });

  test('garbage and a huge file do not hang the parser', () => {
    const started = Date.now();
    parseRobots(
      `${'x'.repeat(200_000)}\n${'User-agent: *\nDisallow: /a*a*a*a*a*b\n'.repeat(5000)}`,
    );
    robotsVerdict(
      parseRobots('User-agent: *\nDisallow: /a*a*a*a*a*a*b'),
      'bot',
      `/${'a'.repeat(5000)}`,
    );
    assert.ok(Date.now() - started < 2000);
    assert.ok(longText(10).length === 10);
  });
});
