import assert from 'node:assert/strict';
import { test } from 'node:test';

import { counts, readIni } from './helpers/fail2ban-filters.mjs';
import { SCAN_ATTACKS, SCAN_ORDINARY, scanLogLine } from './helpers/fail2ban-scan-samples.mjs';

// The committed jails and the scan filter, read without Docker. fail2ban-docker.test.mjs asks the real fail2ban.

const JAILS = readIni('infra/fail2ban/jail.d/claw-nginx.local');

test('every jail that reads the nginx log file says backend = auto', () => {
  // Without it a distribution default of `backend = systemd` wins, logpath is ignored and nothing is ever banned.
  const names = Object.keys(JAILS).filter((name) => name !== 'DEFAULT');
  assert.equal(names.length, 5);
  for (const name of names) assert.equal(JAILS[name].backend, 'auto', name);
});

test('claw-nginx-scan counts every real attack path', () => {
  const missed = SCAN_ATTACKS.filter((path) => !counts('claw-nginx-scan', scanLogLine(path)));
  assert.deepEqual(missed, []);
});

test('claw-nginx-scan never counts an ordinary request that only mentions a probe', () => {
  const banned = SCAN_ORDINARY.filter((path) => counts('claw-nginx-scan', scanLogLine(path, 200)));
  assert.deepEqual(banned, []);
});

test('claw-nginx-scan reads the request line, not a User-Agent that looks like one', () => {
  assert.equal(counts('claw-nginx-scan', scanLogLine('/', 200, 'x\\x22GET /.env HTTP/1.1')), false);
});
