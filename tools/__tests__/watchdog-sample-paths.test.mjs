import assert from 'node:assert/strict';
import { test } from 'node:test';

import { counts, readRepoText } from './helpers/fail2ban-filters.mjs';

// One shared path list (infra/security-samples/scanner-paths.json) for the nginx scanner-probe map, the fail2ban scan
// filter and the watchdog's detector. This file checks the first two; the detector reads the same list in
// apps/claw-security-watchdog/src/__corpus__/sample-paths.spec.ts.

const samples = JSON.parse(readRepoText('infra/security-samples/scanner-paths.json'));
const nginx = readRepoText('infra/nginx/nginx.conf');
const mapStart = nginx.indexOf('map $request_uri $claw_scanner_probe');
const probeRules = [
  ...nginx
    .slice(mapStart, nginx.indexOf('\n    }', mapStart))
    .matchAll(/^\s*"~\*(.+)"\s+1;\s*$/gmu),
].map((match) => new RegExp(match[1], 'i'));

const edgeRefuses = (path) => probeRules.some((rule) => rule.test(path));
const logLine = (path, agent = 'curl/8') =>
  `192.0.2.9 - - [10/Dec/2026:02:00:00 +0000] "GET ${path} HTTP/1.1" 404 146 "-" "${agent}" crawler= verdict=none`;

test('the nginx map was found', () => {
  assert.ok(mapStart > 0);
  assert.ok(probeRules.length > 0);
});

test('nginx refuses exactly the sample paths marked edge', () => {
  for (const { path, edge } of samples.paths) {
    assert.equal(edgeRefuses(path), edge, `edge: ${path}`);
  }
});

test('the fail2ban scan filter counts exactly the sample paths marked scanBan', () => {
  for (const { path, scanBan } of samples.paths) {
    assert.equal(counts('claw-nginx-scan', logLine(path)), scanBan, `scanBan: ${path}`);
  }
});

test('every sample where the three disagree says why, and no reason is left over', () => {
  const used = new Set();
  for (const { path, edge, scanBan, signature, why } of samples.paths) {
    const agree = edge === scanBan && scanBan === signature;
    assert.equal(why === undefined, agree, `why: ${path}`);
    if (why === undefined) continue;
    assert.ok(samples.reasons[why], `unknown reason "${why}": ${path}`);
    used.add(why);
  }
  assert.deepEqual([...used].sort(), Object.keys(samples.reasons).sort());
});

test('fail2ban never counts the watchdog self-test, and nginx refuses it', () => {
  const path = `/.claw-self-test/${'0123456789abcdef'.repeat(2)}`;
  assert.ok(edgeRefuses(path));
  for (const filter of ['scan', 'flood', 'auth', 'fakebot', 'crawler-abuse']) {
    assert.equal(
      counts(`claw-nginx-${filter}`, logLine(path, 'claw-watchdog-self-test')),
      false,
      filter,
    );
  }
});
