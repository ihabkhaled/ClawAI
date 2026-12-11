import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// ADR-101 / rules/75 item 4: the watchdog's host access is read-only mounts of exactly the paths it
// needs. No docker.sock, no root, no added capability, no published port. Each env path must sit
// inside a mount, or the watcher is blind (ENOENT) again.

function block(file) {
  const compose = fs
    .readFileSync(repoPath(`docker/docker-compose.${file}.services.yml`), 'utf8')
    .replaceAll('\r\n', '\n');
  const start = compose.indexOf('\n  security-watchdog:');
  assert.ok(start > 0, `${file}: the service exists`);
  const text = compose.slice(start + 1).split(/\n {2}[a-z]/u)[0] ?? '';
  assert.match(text, /container_name: claw-security-watchdog/u, `${file}: whole block read`);
  const volumes = text.split('\n    volumes:\n')[1]?.split(/\n {4}\S/u)[0] ?? '';
  const mounts = [...volumes.matchAll(/^\s+- ([^:\s]+):([^:\s]+)(?::(\w+))?$/gmu)].map((m) => ({
    source: m[1],
    target: m[2],
    mode: m[3],
  }));
  const env = Object.fromEntries(
    [...text.matchAll(/^ {6}(WATCHDOG_[A-Z_]+): (\S+)$/gmu)].map((m) => [m[1], m[2]]),
  );
  return { text, mounts, env };
}

const insideMount = (mounts, p) =>
  mounts.some((m) => p === m.target || p.startsWith(`${m.target}/`));

for (const file of ['dev', 'prod']) {
  test(`${file}: least privilege, no socket, no port, no root, no added capability`, () => {
    const { text, mounts } = block(file);
    assert.doesNotMatch(text, /docker\.sock/u);
    assert.doesNotMatch(text, /\n\s+ports:/u);
    assert.doesNotMatch(text, /privileged/u);
    assert.doesNotMatch(text, /user:\s*['"]?(root|0)\b/u);
    assert.doesNotMatch(text, /cap_add/u);
    assert.doesNotMatch(text, /network_mode|pid:\s*host/u);
    assert.match(text, /cap_drop:\s*\n\s+- ALL/u);
    assert.match(text, /no-new-privileges:true/u);
    for (const m of mounts) {
      if (m.target === '/var/lib/watchdog/archive') continue; // its own named volume
      if (m.target === '/block-outbox') continue; // the block requests (ADR-282), checked below
      assert.equal(m.mode, 'ro', `${file}: ${m.source} -> ${m.target} must be read-only`);
    }
  });

  test(`${file}: the nginx config and TLS paths point inside a mount`, () => {
    const { mounts, env } = block(file);
    for (const key of [
      'WATCHDOG_NGINX_RUNNING_NGINX_CONF_PATH',
      'WATCHDOG_NGINX_RUNNING_LOCATIONS_CONF_PATH',
      'WATCHDOG_NGINX_COMMITTED_NGINX_CONF_PATH',
      'WATCHDOG_NGINX_COMMITTED_LOCATIONS_CONF_PATH',
      'WATCHDOG_NGINX_TLS_CERT_PATH',
    ]) {
      assert.ok(env[key], `${file}: ${key} is set`);
      assert.ok(insideMount(mounts, env[key]), `${file}: ${key}=${env[key]} is inside a mount`);
    }
    assert.equal(env.WATCHDOG_NGINX_TLS_CERT_PATH, '/certs/claw.crt');
  });
}

for (const file of ['dev', 'prod']) {
  test(`${file}: the sign-in paths can be set, with the product's own as the default`, () => {
    assert.equal(
      block(file).env.WATCHDOG_LOGIN_PATHS,
      '${WATCHDOG_LOGIN_PATHS:-/api/v1/auth/login}',
    );
  });
}

test('prod: log inputs, adm group and monitored domain are wired', () => {
  const { text, mounts, env } = block('prod');
  for (const key of [
    'WATCHDOG_NGINX_ACCESS_LOG_PATHS',
    'WATCHDOG_NGINX_ERROR_LOG_PATHS',
    'WATCHDOG_OS_AUTH_LOG_PATHS',
  ]) {
    assert.ok(env[key], `${key} is set`);
    assert.ok(insideMount(mounts, env[key]), `${key}=${env[key]} is inside a mount`);
  }
  assert.ok(
    mounts.some((m) => m.source === '/var/log/claw-nginx' && m.mode === 'ro'),
    'nginx log tap directory mounted read-only',
  );
  assert.match(text, /group_add:\s*\n\s+- '4'/u, 'adm group, not root');
  assert.match(env.WATCHDOG_MONITORED_DOMAINS, /claw-ai\.co/u);
});

// A single-file mount follows the file, not the name: after logrotate the watchdog read the old auth.log
// and saw no sign-in until the container was recreated. The host collector copies it into its own
// directory, and a directory mount sees every new file.
test('prod: the sign-in log is read from the host collector copy, which a rotation cannot blind', () => {
  const { mounts, env } = block('prod');
  assert.equal(env.WATCHDOG_OS_AUTH_LOG_PATHS, '/host-collector/auth.log');
  assert.ok(
    mounts.some(
      (m) =>
        m.source === '/var/lib/claw-watchdog-host' &&
        m.target === '/host-collector' &&
        m.mode === 'ro',
    ),
    'the collector directory is mounted read-only',
  );
});

// ADR-282: the only host directory the container may write holds the list of addresses to block. The
// root blocker treats it as hostile input; the container gets no socket, capability or firewall access.
test('prod: the only writable host directory is the block outbox', () => {
  const { mounts } = block('prod');
  const writable = mounts.filter((m) => m.mode !== 'ro').map((m) => `${m.source}:${m.target}`);
  assert.deepEqual(writable, [
    'watchdog-archive-data:/var/lib/watchdog/archive',
    '/var/lib/claw-watchdog-blocks:/block-outbox',
  ]);
});

// rules/75 item 4: other files under /var/log can hold secrets.
for (const file of ['dev', 'prod']) {
  test(`${file}: nothing under /var/log is mounted except the nginx log tap directory`, () => {
    const underVarLog = block(file)
      .mounts.map((m) => m.source)
      .filter((source) => source === '/var' || /^\/var\/log(\/|$)/u.test(source))
      .filter((source) => source !== '/var/log/claw-nginx');
    assert.deepEqual(underVarLog, []);
  });
}

test('the host collector writes that copy, readable by the group the container joins', () => {
  const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8');
  const collector = read('infra/host/claw-watchdog-collector.py');
  assert.match(collector, /^DEFAULT_AUTH_LOG = "\/var\/log\/auth\.log"/mu);
  assert.match(collector, /^AUTH_COPY_NAME = "auth\.log"/mu);
  assert.match(
    read('infra/host/claw-watchdog-collector.service'),
    /^SupplementaryGroups=adm\r?$/mu,
  );
  assert.match(read('infra/host/install-watchdog-collector.sh'), /640 adm/u);
});
