import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// Two network boundaries around code that reads hostile web content, in both services compose files:
//   1. The scraping sidecars and research-service's headless browser (TD-047): each on an internal network
//      of its OWN, shared with research-service and the egress proxy and with nothing else, so a page,
//      a redirect or a DNS answer cannot send one to an internal address or to another sidecar. Their
//      only way out is scraper-egress. Firecrawl's own stores sit on a further internal network that only
//      firecrawl-api shares with them.
//   2. yt-dlp for live-service: in video-downloader, which holds no secret and reaches only
//      live-service, whose egress proxy is its way out.
// The live proof of both is scripts/qa/egress-isolation-proof.mjs.

const FILES = ['docker/docker-compose.dev.services.yml', 'docker/docker-compose.prod.services.yml'];
const COMPOSE = new Map(
  FILES.map((file) => [file, parse(readFileSync(repoPath(file), 'utf8'), { merge: true })]),
);

/** Each network of a page-loading group: its subnet and the containers that may be on it besides the two shared ones. */
const GROUPS = {
  'scraper-crawl4ai': { subnet: '10.213.80', members: ['crawl4ai'] },
  'scraper-flaresolverr': { subnet: '10.213.81', members: ['flaresolverr'] },
  'scraper-firecrawl': { subnet: '10.213.82', members: ['firecrawl-api', 'firecrawl-playwright'] },
  'research-browser-link': { subnet: '10.213.83', members: ['research-browser'] },
};
/** The setting that sends each page-loading container through the proxy. */
const PROXY_SETTING = {
  crawl4ai: 'CRAWL4AI_UPSTREAM_PROXY',
  flaresolverr: 'PROXY_URL',
  'firecrawl-api': 'PROXY_SERVER',
  'firecrawl-playwright': 'PROXY_SERVER',
  'research-browser': 'HEADLESS_EGRESS_PROXY',
};
/**
 * The containers that are on every group's network by design: research-service, the deep research worker (same image,
 * it reads the pages of its jobs through the same tiers; production only) and the proxy.
 */
const SHARED_MEMBERS = ['research-service', 'research-worker', 'scraper-egress'];
const sharedIn = (compose) => SHARED_MEMBERS.filter((name) => compose.services[name] !== undefined);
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
  test(`${file}: every sidecar and the browser has a network of its own, shared with nobody else`, () => {
    // The old shared network is the path between one sidecar and another: it must be gone.
    assert.equal(compose.networks['claw-scrapers'], undefined, 'the shared claw-scrapers network');
    for (const [key, group] of Object.entries(GROUPS)) {
      assertIsolated(compose, key, file);
      assert.deepEqual(
        membersOf(compose, key),
        [...group.members, ...sharedIn(compose)].sort(),
        `${key}: a new member is a security review`,
      );
      const [{ subnet, ip_range: pool }] = compose.networks[key].ipam.config;
      assert.equal(subnet, `${group.subnet}.0/24`);
      // The proxy's fixed address is outside the pool, so nothing else can be handed it.
      assert.equal(pool, `${group.subnet}.128/25`);
      assert.equal(
        compose.services['scraper-egress'].networks[key].ipv4_address,
        `${group.subnet}.2`,
      );
    }
    const subnets = Object.values(GROUPS).map((group) => group.subnet);
    assert.equal(new Set(subnets).size, subnets.length, 'no two groups share a subnet');
    for (const [name, service] of Object.entries(compose.services)) {
      if (SHARED_MEMBERS.includes(name)) continue;
      const groups = networksOf(service).filter((key) => key in GROUPS);
      assert.ok(
        groups.length <= 1,
        `${name} is on ${groups.join(', ')}: a sidecar reaches only itself`,
      );
    }
  });

  test(`${file}: the scraping sidecars have no way out but scraper-egress`, () => {
    for (const [key, group] of Object.entries(GROUPS)) {
      const address = `${group.subnet}.2`;
      for (const name of group.members) {
        const container = compose.services[name];
        assert.deepEqual(
          networksOf(container),
          name === 'firecrawl-api' ? [key, 'firecrawl-data'].sort() : [key],
          name,
        );
        const proxy =
          name === 'research-browser' ? `http://${address}:3128` : 'http://scraper-egress:3128';
        assert.equal(container.environment[PROXY_SETTING[name]], proxy, name);
        if (name !== 'research-browser') {
          assert.deepEqual(
            container.dns,
            [address],
            `${name} resolves names through the proxy host`,
          );
        }
        for (const forbidden of ['network_mode', 'extra_hosts', 'ports', 'env_file', 'cap_add']) {
          assert.equal(
            container[forbidden],
            undefined,
            `${name}: ${forbidden} would step around the boundary`,
          );
        }
      }
    }
  });

  test(`${file}: research-service reaches every group, and no other application container does`, () => {
    const research = networksOf(compose.services['research-service']);
    assert.deepEqual(
      research.filter((key) => key in GROUPS),
      Object.keys(GROUPS).sort(),
    );
    assert.ok(research.includes('claw-network'));
    if (compose.services['research-worker'] !== undefined) {
      assert.deepEqual(
        networksOf(compose.services['research-worker']),
        networksOf(compose.services['research-service']),
      );
    }
    for (const [name, service] of Object.entries(compose.services)) {
      if (
        [
          'research-service',
          'research-worker',
          'scraper-egress',
          ...Object.values(GROUPS).flatMap((g) => g.members),
        ].includes(name)
      )
        continue;
      assert.deepEqual(
        networksOf(service).filter((key) => key in GROUPS),
        [],
        `${name} must not be on a scraper network`,
      );
    }
  });

  test(`${file}: the headless browser holds no secret and is the one place Chromium runs`, () => {
    const browser = compose.services['research-browser'];
    // Chromium must not take the host's cores from the API: memory, pids and CPU are all capped.
    assert.equal(browser.cpus, 1);
    assert.ok(browser.mem_limit && browser.pids_limit);
    assert.deepEqual(browser.cap_drop, ['ALL']);
    assert.ok(browser.security_opt.includes('no-new-privileges:true'));
    for (const key of ['env_file', 'ports', 'secrets']) {
      assert.equal(browser[key], undefined, `research-browser must not have ${key}`);
    }
    assert.deepEqual(Object.keys(browser.environment), ['HEADLESS_EGRESS_PROXY']);
    for (const volume of browser.volumes ?? []) {
      assert.match(
        volume,
        /^\.\.\/apps\/claw-research-service\/src:.*:ro$/u,
        'only the read-only source of a dev build',
      );
    }
    assert.equal(browser.image, compose.services['research-service'].image);
    // research-service finds it by this name and port, which its code holds as a constant.
    const constants = readFileSync(
      repoPath('apps/claw-research-service/src/common/constants/headless-fetch.constants.ts'),
      'utf8',
    );
    assert.match(constants, /HEADLESS_BROWSER_PORT = 3300/u);
    assert.match(constants, /ws:\/\/research-browser:/u);
    assert.match(browser.healthcheck.test.at(-1), /3300/u);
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
    assert.deepEqual(networksOf(egress), [...Object.keys(GROUPS), 'scraper-uplink'].sort());
    assert.deepEqual(membersOf(compose, 'scraper-uplink'), ['scraper-egress']);
    assert.deepEqual(egress.cap_drop, ['ALL']);
    for (const key of ['env_file', 'environment', 'volumes', 'ports']) {
      assert.equal(egress[key], undefined, `scraper-egress must not have ${key}`);
    }
    // Always on: the headless browser needs it whatever scraper profiles an install chose.
    assert.equal(egress.profiles, undefined);
    assert.equal(compose.services['research-browser'].profiles, undefined);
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

// A mutation guard: the checks above must fail on the very mistakes they exist for.
test('the guard fails when two sidecars share a network', () => {
  const [, compose] = [...COMPOSE][0];
  const broken = structuredClone(compose);
  broken.services.flaresolverr.networks = ['scraper-crawl4ai'];
  assert.notDeepEqual(
    membersOf(broken, 'scraper-crawl4ai'),
    [...GROUPS['scraper-crawl4ai'].members, ...sharedIn(compose)].sort(),
  );
});
