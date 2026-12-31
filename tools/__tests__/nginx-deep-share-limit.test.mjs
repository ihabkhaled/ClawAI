import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// The anonymous Deep research share read has its own per-address limit on both edges.

const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const EDGES = [
  { zones: 'infra/nginx/nginx.conf', locations: 'infra/nginx/locations.conf' },
  {
    zones: 'infra/nginx/nginx.distributed.conf.template',
    locations: 'infra/nginx/nginx.distributed.conf.template',
  },
];

for (const edge of EDGES) {
  test(`${edge.locations}: the shared link read is limited by address and small`, () => {
    assert.match(
      read(edge.zones),
      /limit_req_zone \$binary_remote_addr zone=research_deep_share:10m rate=60r\/m;/u,
    );
    const found = /location ~\* (\S+) \{([^}]*)\}/gu;
    const [pattern, location] =
      [...read(edge.locations).matchAll(found)]
        .filter((match) => match[1].includes('deep/shared'))
        .map((match) => [match[1], match[2]])[0] ?? [];
    assert.ok(location, 'the location is missing');
    assert.match(location, /limit_req zone=research_deep_share burst=20 nodelay;/u);
    assert.match(location, /limit_req zone=claw_general /u);
    assert.match(location, /client_max_body_size 4k;/u);
    assert.doesNotMatch(location, /add_header/u);
  });
}

for (const { locations } of EDGES) {
  test(`${locations}: the Deep research admin routes take a small body and stay limited`, () => {
    const found = [...read(locations).matchAll(/location ~\* (\S+) \{([^}]*)\}/gu)].find((match) =>
      match[1].includes('deep/admin'),
    );
    assert.ok(found, 'the location is missing');
    const [, pattern, location] = found;
    const path = new RegExp(pattern, 'iu');
    for (const route of ['', '/shares/takedown', '/jobs/abc/share']) {
      assert.match(`/api/v1/Research/deep/admin${route}`, path);
    }
    assert.doesNotMatch('/api/v1/research/deep/administrator', path);
    assert.match(location, /client_max_body_size 64k;/u);
    assert.match(location, /limit_req zone=claw_general /u);
    assert.match(location, /limit_req zone=claw_crawler /u);
  });
}
