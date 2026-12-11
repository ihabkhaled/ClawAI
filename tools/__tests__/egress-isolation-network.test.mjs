import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// Two network boundaries around code that reads hostile web content, in both services compose files:
//   1. The scraping sidecars (TD-047): on an internal network, so a page, a redirect or a DNS answer
//      cannot send them to an internal address. Their only way out is scraper-egress. Firecrawl's
//      own stores sit on a second internal network that only firecrawl-api shares with them.
//   2. yt-dlp for live-service: in video-downloader, which holds no secret and reaches only
//      live-service, whose egress proxy is its way out.
// The live proof of both is scripts/qa/egress-isolation-proof.mjs.

const FILES = ['docker/docker-compose.dev.services.yml', 'docker/docker-compose.prod.services.yml'];
const COMPOSE = new Map(
  FILES.map((file) => [file, parse(readFileSync(repoPath(file), 'utf8'), { merge: true })]),
);

/** The sidecars that load pages, and the setting that sends each one through the proxy. */
const SIDECARS = {
  crawl4ai: 'CRAWL4AI_UPSTREAM_PROXY',
  flaresolverr: 'PROXY_URL',
  'firecrawl-api': 'PROXY_SERVER',
  'firecrawl-playwright': 'PROXY_SERVER',
};
/** Everything that may sit on the sidecars' network. A new member is a security review. */
const SCRAPER_MEMBERS = [...Object.keys(SIDECARS), 'research-service', 'scraper-egress'].sort();
/** Firecrawl's own stores: no page-loading container but firecrawl-api may reach them. */
const FIRECRAWL_STORES = ['firecrawl-postgres', 'firecrawl-rabbitmq', 'firecrawl-redis'];
const FIRECRAWL_DATA_MEMBERS = ['firecrawl-api', ...FIRECRAWL_STORES].sort();
const ISOLATED = {
  'com.docker.network.bridge.gateway_mode_ipv4': 'isolated',
  'com.docker.network.bridge.inhibit_ipv4': 'true',
};

const networksOf = (service) =>
  (Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {})).sort();
const membersOf = (compose, key) =>
  Object.entries(compose.services)
    .filter(([, service]) => networksOf(service).includes(key))
    .map(([name]) => name)
    .sort();

function assertIsolated(compose, key, label) {
  assert.equal(compose.networks[key].internal, true, `${label}: ${key} must be internal`);
  assert.deepEqual(compose.networks[key].driver_opts, ISOLATED, `${label}: ${key} options`);
}

for (const [file, compose] of COMPOSE) {
  test(`${file}: the scraping sidecars have no way out but scraper-egress`, () => {
    assertIsolated(compose, 'claw-scrapers', file);
    assert.deepEqual(membersOf(compose, 'claw-scrapers'), SCRAPER_MEMBERS);
    const address = compose.services['scraper-egress'].networks['claw-scrapers'].ipv4_address;
    // Its address is fixed (the sidecars' `dns:` names it), so nothing else may be handed it.
    const [{ ip_range: pool }] = compose.networks['claw-scrapers'].ipam.config;
    assert.equal(pool, '10.213.77.128/25');
    assert.ok(Number(address.split('.').at(-1)) < 128, 'the fixed address is outside the pool');
    for (const [name, proxySetting] of Object.entries(SIDECARS)) {
      const sidecar = compose.services[name];
      const expected =
        name === 'firecrawl-api' ? ['claw-scrapers', 'firecrawl-data'] : ['claw-scrapers'];
      assert.deepEqual(networksOf(sidecar), expected, name);
      assert.equal(sidecar.environment[proxySetting], 'http://scraper-egress:3128', name);
      assert.deepEqual(sidecar.dns, [address], `${name} resolves names through the proxy host`);
      for (const key of ['network_mode', 'extra_hosts', 'ports', 'env_file', 'cap_add']) {
        assert.equal(sidecar[key], undefined, `${name}: ${key} would step around the boundary`);
      }
    }
  });

  test(`${file}: only firecrawl-api reaches the Firecrawl stores`, () => {
    assertIsolated(compose, 'firecrawl-data', file);
    assert.equal(compose.networks['firecrawl-data'].name, 'claw-firecrawl-data');
    assert.deepEqual(membersOf(compose, 'firecrawl-data'), FIRECRAWL_DATA_MEMBERS);
    for (const name of FIRECRAWL_STORES) {
      assert.deepEqual(networksOf(compose.services[name]), ['firecrawl-data'], name);
    }
  });

  test(`${file}: no sidecar needs the internet to start`, () => {
    // `pnpm start` (the image default) asks the npm registry for pnpm, and dies on this network.
    assert.deepEqual(compose.services['firecrawl-playwright'].command, ['node', 'dist/api.js']);
  });

  test(`${file}: scraper-egress is the only bridge to the internet and holds nothing`, () => {
    const egress = compose.services['scraper-egress'];
    assert.deepEqual(networksOf(egress), ['claw-scrapers', 'scraper-uplink']);
    assert.deepEqual(membersOf(compose, 'scraper-uplink'), ['scraper-egress']);
    assert.deepEqual(egress.cap_drop, ['ALL']);
    for (const key of ['env_file', 'environment', 'volumes', 'ports']) {
      assert.equal(egress[key], undefined, `scraper-egress must not have ${key}`);
    }
    assert.deepEqual([...egress.profiles].sort(), ['crawl4ai', 'firecrawl', 'flaresolverr']);
  });

  test(`${file}: the video downloader holds no secret and reaches only live-service`, () => {
    assertIsolated(compose, 'downloader-link', file);
    assert.deepEqual(membersOf(compose, 'downloader-link'), ['live-service', 'video-downloader']);
    const downloader = compose.services['video-downloader'];
    assert.deepEqual(networksOf(downloader), ['downloader-link']);
    assert.deepEqual(downloader.cap_drop, ['ALL']);
    for (const key of ['env_file', 'ports', 'network_mode', 'extra_hosts', 'cap_add', 'secrets']) {
      assert.equal(downloader[key], undefined, `video-downloader must not have ${key}`);
    }
    const environment = Object.keys(downloader.environment).sort();
    assert.ok(
      environment.every((name) => ['HOME', 'NODE_ENV'].includes(name)),
      `video-downloader is given ${environment.join(', ')}; a new name is a security review`,
    );
    for (const volume of downloader.volumes ?? []) {
      assert.equal(volume, 'video-downloader-tmp:/tmp', 'only its own scratch space');
    }
  });

  test(`${file}: live-service sends yt-dlp to the downloader`, () => {
    const live = compose.services['live-service'];
    assert.equal(live.environment.YTDLP_RUNNER_URL, 'http://video-downloader:8099');
    assert.deepEqual(live.networks['downloader-link'].aliases, [
      live.environment.YTDLP_RUNNER_PROXY_HOST,
    ]);
    assert.ok(live.depends_on['video-downloader']);
  });
}

test('both live-service images pin the same yt-dlp build', () => {
  const pins = ['Dockerfile', 'Dockerfile.dev'].map((name) =>
    readFileSync(repoPath(`apps/claw-live-service/${name}`), 'utf8').match(
      /ARG YTDLP_VERSION=(\S+)\r?\nARG YTDLP_SHA256=([\da-f]{64})/u,
    ),
  );
  assert.ok(pins[0] && pins[1], 'both pin a version and its checksum');
  assert.deepEqual(pins[0].slice(1), pins[1].slice(1));
});
