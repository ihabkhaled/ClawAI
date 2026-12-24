import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// A production network that running containers use may be ADDED TO the compose file, never renamed, removed or given
// other options by an ordinary release. The deployer moves services in stages (`compose up --no-deps <service>`). When
// a network gets another name, compose removes the old one while the services of a later stage are still attached:
// Docker refuses ("has active endpoints") and the services already stopped stay down. That was the outage of
// 2026-12-11 (memory/deployment-lessons.md). When only its options change, compose 5.8 warns and leaves the old network,
// so an isolation change would silently not apply. Adding a network does neither: compose only creates it. The rename
// and the addition are shown with real containers by scripts/qa/compose-network-rollout-proof.mjs.
//
// Adding a network: add it here as well. Changing or removing one: it needs a planned stop of every member, not a
// staged deploy, and this list changes in the same commit as the runbook of that stop.

const ISOLATED = {
  'com.docker.network.bridge.gateway_mode_ipv4': 'isolated',
  'com.docker.network.bridge.inhibit_ipv4': 'true',
};
const internal = (name, block) => ({
  name,
  driver: 'bridge',
  internal: true,
  driver_opts: ISOLATED,
  ...(block === undefined
    ? {}
    : {
        ipam: { config: [{ subnet: `10.213.${block}.0/24`, ip_range: `10.213.${block}.128/25` }] },
      }),
});

const PRODUCTION_NETWORKS = {
  'claw-network': { external: true, name: 'claw-network' },
  'scraper-crawl4ai': internal('claw-scraper-crawl4ai', 80),
  'scraper-flaresolverr': internal('claw-scraper-flaresolverr', 81),
  'scraper-firecrawl': internal('claw-scraper-firecrawl', 82),
  'research-browser-link': internal('claw-research-browser', 83),
  'firecrawl-data': internal('claw-firecrawl-data'),
  'scraper-uplink': { name: 'claw-scrapers-uplink', driver: 'bridge' },
  'highlight-link': internal('claw-highlight-link'),
  'highlight-egress': internal('claw-highlight-egress'),
  'highlight-scan': internal('claw-highlight-scan'),
  'highlight-scan-uplink': { name: 'claw-highlight-scan-uplink', driver: 'bridge' },
  'highlight-uplink': { name: 'claw-highlight-uplink', driver: 'bridge' },
  'downloader-link': internal('claw-downloader-link'),
  'convert-link': internal('claw-convert-link'),
};

test('no existing production network is renamed, removed or changed by this release', () => {
  const { networks } = parse(
    readFileSync(repoPath('docker/docker-compose.prod.services.yml'), 'utf8'),
  );
  for (const [key, definition] of Object.entries(PRODUCTION_NETWORKS)) {
    assert.deepEqual(
      networks[key],
      definition,
      `${key}: a staged deploy cannot change a network that is in use (outage of 2026-12-11); see this file's header`,
    );
  }
  assert.deepEqual(
    Object.keys(networks).sort(),
    Object.keys(PRODUCTION_NETWORKS).sort(),
    'a new network is added to PRODUCTION_NETWORKS too, so the next release cannot change it unnoticed',
  );
});
