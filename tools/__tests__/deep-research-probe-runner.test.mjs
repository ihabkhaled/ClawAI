// Deep research probe: the runner (resume, repeatability, summaries), the pluggable methods M2 and M5, the seed converter
// and the command line.
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { parseArgs } from '../../scripts/qa/deep-research-catalog/lib/options.mjs';
import { runProbe, validateSites } from '../../scripts/qa/deep-research-catalog/lib/runner.mjs';
import { compareRuns, readRows } from '../../scripts/qa/deep-research-catalog/lib/summary.mjs';
import { parseSeed } from '../../scripts/qa/deep-research-catalog/seed-to-sites.mjs';
import { articlePage, fastOptions, html, longText, startSite } from './helpers/probe-fixtures.mjs';

const servers = [];
const folders = [];
const host = async (routes) => {
  const started = await startSite(routes);
  servers.push(started);
  return started;
};
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'dr-probe-'));
  folders.push(dir);
  return dir;
};
after(async () => {
  await Promise.all(servers.map((server) => server.close()));
  for (const dir of folders) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const NO_ROBOTS = { '/robots.txt': { status: 404 } };
const goodSite = () =>
  host({
    ...NO_ROBOTS,
    '/': {
      body: html(
        'Good',
        `<main><p>${longText(400)}</p><a href="/2026/the-story-of-the-harbour">The story of the harbour today</a><form action="/s" method="get"><input name="q"></form></main>`,
      ),
    },
    '/2026/the-story-of-the-harbour': { body: articlePage('Story', 700) },
    '/s?q=news': { body: articlePage('Results', 500) },
  });
const run = (sites, outDir, extra = {}, clientOptions = {}) =>
  runProbe({
    sites,
    options: { ...fastOptions(), fresh: false, ...extra },
    outDir,
    label: 'test',
    clientOptions: { allowLocalForTests: true, ...clientOptions },
  });

describe('runner', () => {
  test('writes one row per probe, a site row with the verdict, and summary.md and summary.json', async () => {
    const good = await goodSite();
    const out = folder();
    const result = await run([good.site()], out);
    assert.equal(result.finished, 1);
    const rows = readRows(`${out}/rows.jsonl`);
    assert.ok(rows.some((row) => row.kind === 'run'));
    assert.ok(rows.filter((row) => row.kind === 'probe').length >= 6);
    assert.equal(rows.find((row) => row.kind === 'site').verdict, 'READ_LIVE');
    assert.match(readFileSync(`${out}/summary.md`, 'utf8'), /\| READ_LIVE \| 1 \|/u);
    assert.equal(JSON.parse(readFileSync(`${out}/summary.json`, 'utf8')).verdicts.READ_LIVE, 1);
  });

  test('a stopped run resumes: finished sites are not asked again, and a half-written last line is ignored', async () => {
    const [a, b, c] = [await goodSite(), await goodSite(), await goodSite()];
    const sites = [a, b, c].map((target, index) =>
      target.site({ domain: `${target.host}`, name: `s${index}` }),
    );
    const out = folder();
    await run(sites, out, { limit: 1, concurrency: 1 });
    const hitsAfterFirst = [a, b, c].map((target) => target.hits.length);
    assert.ok(hitsAfterFirst[0] > 0);
    assert.deepEqual(hitsAfterFirst.slice(1), [0, 0]);
    appendFileSync(`${out}/rows.jsonl`, '{"kind":"si');
    const second = await run(sites, out, { concurrency: 1 });
    assert.equal(second.finished, 2);
    assert.equal(a.hits.length, hitsAfterFirst[0]);
    assert.equal(readRows(`${out}/rows.jsonl`).filter((row) => row.kind === 'site').length, 3);
    const third = await run(sites, out);
    assert.equal(third.finished, 0);
  });

  test('--fresh starts over; --only and --limit select sites', async () => {
    const [a, b] = [await goodSite(), await goodSite()];
    const sites = [a.site(), b.site()];
    const out = folder();
    await run(sites, out, { only: b.host });
    assert.equal(a.hits.length, 0);
    assert.ok(b.hits.length > 0);
    const again = await run(sites, out, { fresh: true, only: b.host });
    assert.equal(again.finished, 1);
  });

  test('the same run twice gives the same verdicts on stable sites, mixed outcomes included', async () => {
    const good = await goodSite();
    const wall = await host({ ...NO_ROBOTS, '/': { status: 403, body: 'no' } });
    const dead = await host({ ...NO_ROBOTS });
    const shell = await host({ ...NO_ROBOTS, '/': { body: html('Shell', '<div></div>') } });
    const sites = [good, wall, dead, shell].map((target) => target.site());
    const [first, second] = [folder(), folder()];
    await run(sites, first);
    await run(sites, second);
    const comparison = compareRuns(
      readRows(`${first}/rows.jsonl`),
      readRows(`${second}/rows.jsonl`),
    );
    assert.equal(comparison.verdictsEqual, true);
    assert.equal(comparison.different.length, 0);
    assert.deepEqual(
      readRows(`${first}/rows.jsonl`)
        .filter((row) => row.kind === 'site')
        .map((row) => row.verdict)
        .sort(),
      ['BLOCKED', 'DEAD', 'METADATA_ONLY', 'READ_LIVE'],
    );
  });

  test('a site that makes the probe throw becomes a recorded result, not a crash', async () => {
    const out = folder();
    const result = await runProbe({
      sites: [
        {
          domain: 'broken.example',
          baseUrl: 'http://broken.example',
          get sampleUrls() {
            throw new Error('boom');
          },
        },
      ],
      options: { ...fastOptions(), fresh: false },
      outDir: out,
    });
    assert.equal(result.finished, 1);
    assert.equal(
      readRows(`${out}/rows.jsonl`).find((row) => row.kind === 'site').reason,
      'probe_crashed',
    );
  });

  test('the site list is validated: bad domains and duplicates are dropped', () => {
    const sites = validateSites([
      { domain: 'Example.ORG' },
      { domain: 'example.org' },
      { domain: 'a b.com' },
      { domain: '' },
      {},
      { domain: 'x.test:8080' },
    ]);
    assert.deepEqual(
      sites.map((site) => site.domain),
      ['example.org', 'x.test:8080'],
    );
    assert.throws(() => validateSites({}));
  });

  test('without the local-host allowance a probe of a local address is a recorded refusal', async () => {
    const good = await goodSite();
    const out = folder();
    await runProbe({
      sites: [good.site()],
      options: { ...fastOptions({ allowLocalForTests: false }), fresh: false },
      outDir: out,
    });
    assert.equal(good.hits.length, 0);
    const site = readRows(`${out}/rows.jsonl`).find((row) => row.kind === 'site');
    assert.equal(site.verdict, 'DEAD');
  });
});

describe('M2 and M5 are pluggable and skipped with a reason', () => {
  test('with no addresses given both are skipped, the run says why, and no row is written for them', async () => {
    const good = await goodSite();
    const out = folder();
    await run([good.site()], out);
    const rows = readRows(`${out}/rows.jsonl`);
    const methods = rows.find((row) => row.kind === 'run').methods;
    assert.equal(methods.M2.enabled, false);
    assert.match(methods.M2.reason, /--fetch-api/u);
    assert.equal(methods.M5.enabled, false);
    assert.match(methods.M5.reason, /--search-config/u);
    assert.ok(!rows.some((row) => row.method === 'M2' || row.method === 'M5'));
    assert.match(readFileSync(`${out}/summary.md`, 'utf8'), /M2: skipped, no --fetch-api/u);
  });

  test('M2 posts to the product route with the service token taken from the environment, and the token is never written', async () => {
    process.env.PROBE_TEST_TOKEN = 'fixture-token-value-1';
    const api = await host({
      '/internal/research/fetch': (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            content: longText(400),
            thinContent: false,
            servedBy: 'HTTP',
            archivedAt: null,
          }),
        );
      },
    });
    const good = await goodSite();
    const out = folder();
    await run([good.site()], out, {
      fetchApi: api.origin,
      fetchTokenEnv: 'PROBE_TEST_TOKEN',
      fetchUserId: 'qa-user',
    });
    assert.equal(api.hits[0].auth, 'Service fixture-token-value-1');
    const text =
      readFileSync(`${out}/rows.jsonl`, 'utf8') +
      readFileSync(`${out}/summary.md`, 'utf8') +
      readFileSync(`${out}/summary.json`, 'utf8');
    assert.ok(!text.includes('fixture-token-value-1'));
    const m2 = readRows(`${out}/rows.jsonl`).filter((row) => row.method === 'M2');
    assert.equal(m2.length, 3);
    assert.ok(m2.every((row) => row.outcome === 'READ' && row.servedBy === 'HTTP'));
  });

  test('M2 turns off by itself when the token variable is empty or the user id is missing', async () => {
    const good = await goodSite();
    delete process.env.PROBE_TEST_EMPTY;
    const out = folder();
    await run([good.site()], out, {
      fetchApi: 'http://127.0.0.1:9',
      fetchTokenEnv: 'PROBE_TEST_EMPTY',
      fetchUserId: 'u',
    });
    assert.equal(
      readRows(`${out}/rows.jsonl`).find((row) => row.kind === 'run').methods.M2.enabled,
      false,
    );
  });

  test('M2 recording an archived copy gives the ARCHIVED verdict for a site that is blocked live', async () => {
    process.env.PROBE_TEST_TOKEN = 'fixture-token-value-1';
    const api = await host({
      '/internal/research/fetch': (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            content: longText(400),
            thinContent: false,
            servedBy: 'ARCHIVE',
            archivedAt: '2026-01-01T00:00:00Z',
          }),
        );
      },
    });
    const wall = await host({
      ...NO_ROBOTS,
      '/': { status: 200, body: html('Shell', '<div></div>') },
    });
    const out = folder();
    await run([wall.site()], out, {
      fetchApi: api.origin,
      fetchTokenEnv: 'PROBE_TEST_TOKEN',
      fetchUserId: 'qa-user',
    });
    assert.equal(
      readRows(`${out}/rows.jsonl`).find((row) => row.kind === 'site').verdict,
      'ARCHIVED',
    );
  });

  test('M5 asks each configured engine with site:<domain>, sends the key from the environment only, and a blocked site found this way is SNIPPET_ONLY', async () => {
    process.env.PROBE_TEST_ENGINE_KEY = 'fixture-engine-key-2';
    const wall = await host({ ...NO_ROBOTS, '/': { status: 403, body: 'no' } });
    const engine = await host({
      '/search': (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            organic_results: [
              {
                title: 'A page',
                link: `http://${wall.host}/x`,
                snippet: 'A snippet of text about the harbour',
              },
            ],
          }),
        );
      },
    });
    const dir = folder();
    const config = join(dir, 'engines.json');
    writeFileSync(
      config,
      JSON.stringify([
        {
          name: 'test-engine',
          urlTemplate: `${engine.origin}/search?q={query}`,
          keyEnv: 'PROBE_TEST_ENGINE_KEY',
          keyName: 'X-Api-Key',
          keyScheme: 'Key',
        },
        {
          name: 'no-key-engine',
          urlTemplate: `${engine.origin}/search?q={query}`,
          keyEnv: 'PROBE_TEST_MISSING_KEY',
        },
      ]),
    );
    delete process.env.PROBE_TEST_MISSING_KEY;
    const out = folder();
    await run([wall.site()], out, { searchConfig: config });
    assert.match(decodeURIComponent(engine.hits[0].path), /q=site:127\.0\.0\.1:\d+/u);
    const rows = readRows(`${out}/rows.jsonl`);
    assert.equal(rows.find((row) => row.kind === 'site').verdict, 'SNIPPET_ONLY');
    const methods = rows.find((row) => row.kind === 'run').methods;
    assert.deepEqual(methods.M5.engines, ['test-engine']);
    assert.equal(methods.M5.skippedEngines[0].engine, 'no-key-engine');
    const all =
      readFileSync(`${out}/rows.jsonl`, 'utf8') + readFileSync(`${out}/summary.md`, 'utf8');
    assert.ok(!all.includes('fixture-engine-key-2'));
  });
});

describe('seed converter and command line', () => {
  const SEED = `## Part 1 — World platforms

| # | Platform | Type | Read one public URL | Search | Conf |
| - | -------- | ---- | ------------------- | ------ | ---- |
| 1 | Facebook | social | OEM | SITE | M |
| 34 | Bluesky | social | ATP | search API | H |
| 99 | Unknown Thing | social | ? | ? | L |

### World independent, free-expression and small-web test targets

reuters.com, apnews.com, nostr.com?, search.marginalia.nu

## Part 2 — Countries

### Middle East

- **Egypt** — Local: youm7.com, masrawy.com. Mainstream: ahram.org.eg. Independent: madamasr.com (blocked), zawia3.com?. Languages: Arabic, English.
- **Iran** — Local: aparat.com. Independent/exile (blocked): iranintl.com. Languages: Persian, English.
- **Syria** — Mainstream: sana.sy. Independent: to research. Languages: Arabic.
- **Pan-Arab** — aljazeera.net, bbc.com/arabic, youm7.com.

## Part 3 — Still missing
Europe: Malta.
`;

  test('platforms get their domain, countries their lanes, languages and flags; unknown names and prose are skipped', () => {
    const sites = parseSeed(SEED);
    const by = Object.fromEntries(sites.map((site) => [site.domain, site]));
    assert.equal(by['facebook.com'].sourceType, 'social');
    assert.deepEqual(by['bsky.app'].protocols, ['atproto']);
    assert.equal(by['reuters.com'].lane, 'independent');
    assert.equal(by['nostr.com'].unverified, true);
    assert.deepEqual(
      [by['madamasr.com'].blockedAtHome, by['madamasr.com'].lane, by['madamasr.com'].languages],
      [true, 'independent', ['Arabic', 'English']],
    );
    assert.equal(by['zawia3.com'].unverified, true);
    assert.equal(by['iranintl.com'].blockedAtHome, true);
    assert.equal(by['youm7.com'].sourceType, 'community');
    assert.deepEqual(by['youm7.com'].countries, ['Egypt', 'Pan-Arab']);
    assert.equal(by['bbc.com'].sampleUrls.home, 'https://bbc.com/arabic');
    assert.ok(
      !by['to'] && !Object.keys(by).some((domain) => domain.includes(' ') || domain === 'research'),
    );
    assert.equal(Object.keys(by).length, new Set(Object.keys(by)).size);
    assert.ok(!by['unknown thing']);
  });

  test('the command line takes numbers and text, and refuses the rest', () => {
    const options = parseArgs([
      '--sites',
      'a.json',
      '--out',
      'o',
      '--concurrency',
      '2',
      '--host-delay-ms',
      '500',
      '--fresh',
    ]);
    assert.deepEqual(
      [options.sites, options.concurrency, options.hostDelayMs, options.fresh],
      ['a.json', 2, 500, true],
    );
    assert.throws(() => parseArgs(['--nope']), /unknown option/u);
    assert.throws(() => parseArgs(['--concurrency']), /needs a value/u);
    assert.throws(() => parseArgs(['--timeout-ms', 'soon']), /needs a number/u);
    assert.equal(parseArgs(['--concurrency', '0']).concurrency, 1);
    assert.equal('allowLocalForTests' in parseArgs([]), false);
    assert.throws(() => parseArgs(['--allow-local-for-tests', 'true']));
  });
});
