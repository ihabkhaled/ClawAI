import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// ADR-274 (amended 2026-12-06) and ADR-285: nginx reaches the security watchdog in exactly two
// places, the admin dashboard list under /api/v1/admin/watchdog and the one public ok / not-ok check.
// Nothing else of that service may ever get a route: not its detailed heartbeat, not its settings
// surface, not its port. The service verifies the admin JWT itself, so an unauthenticated request to
// the dashboard API is answered 401 there.
//
// One endpoint on the dashboard list is a deliberate third entry, `own-pass` (ADR-274 amendment):
// it is reachable only with a live admin and a signed token (apps/claw-security-watchdog/src/
// alerting/http/own-pass.routes.ts), and being inside the anchored list it still cannot widen to any
// other path. The list below stays exact; anything not named in it is refused as before.

// The exact, anchored list both edges must route. A new endpoint is added here on purpose.
const ROUTE_LINE = `location ~ ^/api/v1/admin/watchdog/(${[
  'alerts',
  'alerts/search',
  'heartbeats',
  'heartbeats/history',
  'events',
  'insights',
  'actions',
  'actions/search',
  'export',
  'alerts/[0-9a-f]+-[0-9a-f-]+',
  'alerts/[A-Za-z0-9_-]+/ack',
  'alerts/[0-9a-f]+-[0-9a-f-]+/(notes|snooze|resolve|triage)',
  'alerts-bulk-ack',
  'suppressions',
  'suppressions/[A-Za-z0-9_-]+/revoke',
  'false-positives',
  'on-call',
  'own-pass',
  'posture',
  'ops-status',
  'dashboard',
  'signals',
  'addresses/[0-9A-Fa-f.:]+',
  'response',
  'response/settings',
  'response/blocks',
  'response/blocks/[A-Za-z0-9-]+/unblock',
  'row-flagging',
  'row-flagging/settings',
  'tunable-settings',
  'tunable-settings/watchdog[A-Za-z0-9_.]+',
  'tunable-settings/watchdog[A-Za-z0-9_.]+/history',
  'ai',
  'ai/settings',
  'ai/analyses/[A-Za-z0-9_-]+',
].join('|')})$ {`;

const edge = fs
  .readFileSync(repoPath('infra/nginx/locations.conf'), 'utf8')
  .replaceAll('\r\n', '\n')
  .replaceAll(/^\s*#.*$/gmu, ''); // comments may name what must never be routed
const nginxConf = fs.readFileSync(repoPath('infra/nginx/nginx.conf'), 'utf8');
const proxyTargets = [...edge.matchAll(/security-watchdog[^\s;]*/gu)].map((match) => match[0]);

const PUBLIC_CHECK_LINE = 'location = /api/v1/watchdog-check {';

/** The public check: one exact path, one fixed upstream path, no query string, its own limit. */
function assertPublicCheck(block) {
  assert.ok(block.includes(PUBLIC_CHECK_LINE), 'an exact location, never a prefix or a regex');
  assert.match(block, /rewrite \^ \/health\/public-check\? break;/u);
  assert.match(block, /limit_req zone=watchdog_check burst=\d+ nodelay;/u);
  assert.match(block, /limit_req zone=claw_general/u);
  assert.doesNotMatch(block, /heartbeat|auth_request|\$request_uri/u);
}

test('the watchdog is reached in two places only: the dashboard list and the public check', () => {
  const locations = [...edge.matchAll(/location\s+[^{]*\{[^}]*security-watchdog[^}]*\}/gu)];
  assert.equal(locations.length, 2, 'two location blocks name the watchdog');
  assertPublicCheck(locations[1][0]);
  assert.match(
    nginxConf,
    /limit_req_zone \$binary_remote_addr zone=watchdog_check:1m rate=12r\/m;/u,
  );
  assert.ok(
    locations[0][0].includes(ROUTE_LINE),
    'an anchored regex of the listed endpoints, never a prefix',
  );
  assert.match(
    locations[0][0],
    /rewrite \^\/api\/v1\/admin\/watchdog\/\(\.\*\)\$ \/api\/admin\/watchdog\/\$1 break;/u,
  );
  assert.match(locations[0][0], /limit_req zone=claw_general/u);
});

test('the only upstream is the watchdog HTTP port, never a published port or another path', () => {
  assert.deepEqual(
    [...new Set(proxyTargets.filter((t) => t.startsWith('security-watchdog:')))],
    ['security-watchdog:4100'],
  );
  assert.doesNotMatch(edge, /\/health\/heartbeat/u);
  assert.doesNotMatch(edge, /\/watchdog\/admin/u);
  assert.doesNotMatch(nginxConf, /security-watchdog/u);
});

test('the watchdog container still publishes no host port', () => {
  for (const file of ['dev', 'prod']) {
    const compose = fs.readFileSync(repoPath(`docker/docker-compose.${file}.services.yml`), 'utf8');
    const start = compose.indexOf('\n  security-watchdog:');
    assert.ok(start > 0, `${file}: the service exists`);
    const rest = compose.slice(start + 1).split(/\n {2}[a-z]/u)[0] ?? '';
    assert.match(
      rest,
      /container_name: claw-security-watchdog/u,
      `${file}: the whole block was read`,
    );
    assert.doesNotMatch(rest, /\n\s+ports:/u, `${file}: no ports key on security-watchdog`);
  }
});

test('the distributed edge routes the same endpoints and nothing else of the watchdog', () => {
  const template = fs
    .readFileSync(repoPath('infra/nginx/nginx.distributed.conf.template'), 'utf8')
    .replaceAll('\r\n', '\n')
    .replaceAll(/^\s*#.*$/gmu, '');
  const locations = [...template.matchAll(/location\s+[^{]*\{[^}]*origin_watchdog[^}]*\}/gu)];
  assert.equal(locations.length, 2, 'two locations name the watchdog origin');
  assert.ok(locations[0][0].includes(ROUTE_LINE), 'the same list as the single-host edge');
  assertPublicCheck(locations[1][0]);
  assert.match(
    template,
    /limit_req_zone \$binary_remote_addr zone=watchdog_check:1m rate=12r\/m;/u,
  );
  assert.match(
    template,
    /map \$host \$origin_watchdog\s*\{ default "\$\{CLAW_WATCHDOG_ORIGIN\}"; \}/u,
  );
  const example = fs.readFileSync(repoPath('infra/nginx/.env.distributed.example'), 'utf8');
  assert.match(example, /^CLAW_WATCHDOG_ORIGIN=\S+:\d+$/mu);
  assert.doesNotMatch(template, /\/health\/heartbeat|\/watchdog\/admin/u);
});

test('the watchdog trusts the internal root CA, or its calls to auth-service would all fail', () => {
  for (const file of ['dev', 'prod']) {
    const compose = fs.readFileSync(repoPath(`docker/docker-compose.${file}.services.yml`), 'utf8');
    const start = compose.indexOf('\n  security-watchdog:');
    const block = compose.slice(start + 1).split(/\n {2}[a-z]/u)[0] ?? '';
    assert.match(
      block,
      /AUTH_SERVICE_URL: https:\/\/auth-service:4001/u,
      `${file}: https upstream`,
    );
    assert.match(block, /NODE_EXTRA_CA_CERTS: \/certs\/rootCA\.pem/u, `${file}: root CA set`);
    assert.match(block, /- \.\.\/certs:\/certs:ro/u, `${file}: certs mounted read-only`);
  }
});
