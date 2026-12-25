import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// health-service never connects to these processes: the service that already shares a network with each one reports
// it (DEPENDENCY_PROBES). This pins that path in both stacks, so the report cannot silently become a false DOWN.
const PATHS = [
  ['video-downloader', 'live-service'],
  ['research-browser', 'research-service'],
];
const networksOf = (service) =>
  Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {});

for (const stack of ['dev', 'prod']) {
  const { services } = parse(
    readFileSync(repoPath(`docker/docker-compose.${stack}.services.yml`), 'utf8'),
  );
  for (const [target, reporter] of PATHS) {
    test(`${stack}: ${reporter} shares a network with ${target}`, () => {
      const shared = networksOf(services[target]).filter((name) =>
        networksOf(services[reporter]).includes(name),
      );
      assert.ok(shared.length > 0);
    });
    test(`${stack}: health-service stays off the network of ${target}`, () => {
      const private_ = networksOf(services[target]);
      assert.deepEqual(
        networksOf(services['health-service']).filter((name) => private_.includes(name)),
        [],
      );
    });
  }
}
