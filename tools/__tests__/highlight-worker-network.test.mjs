import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The network boundary of the Highlight Studio media worker (ADR-237, ADR-259). The worker runs untrusted decoders
// and yt-dlp, so its container must have NO route to the shared Docker network, to a datastore, to the Docker host
// or to the internet. It sits on three internal networks that leave the host without an address, and reaches
// exactly: live-service (the worker gateway), highlight-db-relay (one TCP target: pg-live:5432), highlight-egress
// (the public-address-only forward proxy) and highlight-clamav (the upload scanner, over clamd's TCP protocol only).
// The scanner has the one route to the internet of the group, on a network of its own that the worker is not on,
// for its own signature updates. These tests read EVERY compose file, so putting the worker back on a shared
// network, or adding a datastore or any other service to one of its networks, fails here.
// Runbook: docs/11-runbooks/runbook-highlight-worker.md, "Network boundary".

const read = (relative) => readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const COMPOSE_FILES = readdirSync(repoPath('docker'))
  .filter((file) => /^docker-compose\..*\.yml$/u.test(file))
  .sort();
const COMPOSE = new Map(COMPOSE_FILES.map((file) => [file, parse(read(`docker/${file}`))]));
const PROD = COMPOSE.get('docker-compose.prod.services.yml');

const LINK = 'highlight-link';
const EGRESS = 'highlight-egress';
const UPLINK = 'highlight-uplink';
const SCAN = 'highlight-scan';
const SCAN_UPLINK = 'highlight-scan-uplink';
/** The worker's networks and who else may be on each one. A new member is a security review. */
const MEMBERS = {
  [LINK]: ['highlight-db-relay', 'highlight-worker', 'live-service'],
  [EGRESS]: ['highlight-egress', 'highlight-worker'],
  [UPLINK]: ['highlight-egress'],
  [SCAN]: ['highlight-clamav', 'highlight-worker'],
  [SCAN_UPLINK]: ['highlight-clamav'],
};
/** What each service of the boundary is attached to. */
const ATTACHMENTS = {
  'highlight-worker': [EGRESS, LINK, SCAN],
  'highlight-db-relay': ['claw-network', LINK],
  'highlight-egress': [EGRESS, UPLINK],
  'highlight-clamav': [SCAN, SCAN_UPLINK],
  // downloader-link: its video downloader, pinned by egress-isolation-network.test.mjs.
  'live-service': ['claw-network', 'downloader-link', LINK],
};
/** The scanner image: the official one, pinned by version AND digest (they move together, in the compose files). */
const CLAMAV_IMAGE =
  'clamav/clamav-debian:1.5.5@sha256:5d5e5c417136d53eb326985c8cb7b39427e8cd70f1d8d1ab039622d80322e7cf';
const INTERNAL_OPTIONS = {
  // Docker 28 and later: the bridge gets no host address at all.
  'com.docker.network.bridge.gateway_mode_ipv4': 'isolated',
  // Older engines: the same effect through the older option.
  'com.docker.network.bridge.inhibit_ipv4': 'true',
};

/** A service's network names, whether the list or the mapping form was used. */
const networksOf = (service) =>
  (Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {})).sort();

/** The real Docker name of a network key in one compose file. */
const dockerName = (compose, key) => compose.networks?.[key]?.name ?? key;

/** `file/service` of every service in any compose file attached to the Docker network `name`. */
function attachedTo(name) {
  const found = [];
  for (const [file, compose] of COMPOSE) {
    for (const [serviceName, service] of Object.entries(compose.services ?? {})) {
      if (networksOf(service).some((key) => dockerName(compose, key) === name)) {
        found.push({ file, service: serviceName });
      }
    }
  }
  return found;
}

test('the worker is on its three internal networks and nothing else, never the shared one', () => {
  for (const [file, compose] of COMPOSE) {
    const worker = compose.services?.['highlight-worker'];
    if (worker === undefined) continue;
    assert.deepEqual(networksOf(worker), ATTACHMENTS['highlight-worker'], file);
    for (const key of ['network_mode', 'extra_hosts', 'links', 'external_links', 'dns']) {
      assert.equal(worker[key], undefined, `${file}: ${key} would step around the boundary`);
    }
    assert.equal(worker.ports, undefined, file);
    assert.equal(worker.privileged, undefined, file);
    assert.equal(worker.cap_add, undefined, file);
  }
  assert.ok(PROD.services['highlight-worker'], 'production declares the worker');
});

test('every service of the boundary is attached to exactly its listed networks', () => {
  for (const [name, expected] of Object.entries(ATTACHMENTS)) {
    const service = PROD.services[name];
    assert.ok(service, `${name} is declared`);
    assert.deepEqual(networksOf(service), expected, name);
  }
});

test('no datastore and no other service is ever on one of the worker networks, in any compose file', () => {
  for (const [key, members] of Object.entries(MEMBERS)) {
    const name = dockerName(PROD, key);
    assert.equal(name, `claw-${key}`);
    const attached = attachedTo(name);
    assert.deepEqual(
      attached.map((entry) => entry.service).sort(),
      members,
      `${name} may hold only ${members.join(', ')}; got ${JSON.stringify(attached)}`,
    );
    for (const { file } of attached) assert.equal(file, 'docker-compose.prod.services.yml');
  }
});

test('the worker shares no network with any service of any databases or runtime compose file', () => {
  const workerNetworks = new Set(
    networksOf(PROD.services['highlight-worker']).map((key) => dockerName(PROD, key)),
  );
  for (const [file, compose] of COMPOSE) {
    if (file === 'docker-compose.prod.services.yml') continue;
    for (const [serviceName, service] of Object.entries(compose.services ?? {})) {
      const shared = networksOf(service).filter((key) =>
        workerNetworks.has(dockerName(compose, key)),
      );
      assert.deepEqual(shared, [], `${file}: ${serviceName} shares a network with the worker`);
    }
    for (const key of Object.keys(compose.networks ?? {})) {
      assert.ok(
        !workerNetworks.has(dockerName(compose, key)),
        `${file} must not declare a worker network`,
      );
    }
  }
});

test('the worker networks are internal and leave the Docker host without an address', () => {
  for (const key of [LINK, EGRESS, SCAN]) {
    const network = PROD.networks[key];
    assert.equal(network.internal, true, `${key}: no route out, no cloud metadata`);
    assert.equal(network.driver, 'bridge');
    assert.deepEqual(network.driver_opts, INTERNAL_OPTIONS, `${key}: no host gateway`);
    assert.notEqual(network.external, true, `${key}: compose creates it with these settings`);
    assert.notEqual(network.attachable, true, key);
    assert.notEqual(network.enable_ipv6, true, `${key}: no IPv6 path to the host`);
  }
  const uplink = PROD.networks[UPLINK];
  assert.notEqual(uplink.internal, true, 'the proxy needs the internet');
  assert.notEqual(uplink.enable_ipv6, true);
  const scanUplink = PROD.networks[SCAN_UPLINK];
  assert.notEqual(scanUplink.internal, true, 'the scanner needs the internet for its signatures');
  assert.notEqual(scanUplink.enable_ipv6, true);
  assert.equal(scanUplink.external, undefined, 'compose creates it');
  assert.equal(dockerName(PROD, SCAN_UPLINK), 'claw-highlight-scan-uplink');
});

test('the worker is on no network the scanner uses to reach the internet, and the scanner is on no shared one', () => {
  const worker = networksOf(PROD.services['highlight-worker']);
  assert.ok(
    !worker.includes(SCAN_UPLINK),
    'the worker must have no route out through the scanner network',
  );
  const scanner = PROD.services['highlight-clamav'];
  assert.deepEqual(networksOf(scanner), [SCAN, SCAN_UPLINK]);
  for (const key of ['claw-network', LINK, EGRESS, UPLINK]) {
    assert.ok(!networksOf(scanner).includes(key), `the scanner must not join ${key}`);
  }
  // Nothing else may reach the scanner: no published port in any compose file, production or development.
  for (const [file, compose] of COMPOSE) {
    const service = compose.services?.['highlight-clamav'];
    if (service === undefined) continue;
    assert.equal(service.ports, undefined, `${file}: the scanner publishes no port`);
    assert.equal(service.network_mode, undefined, file);
    assert.equal(service.privileged, undefined, file);
    assert.equal(service.cap_add, undefined, file);
  }
});

test('the scanner is the official image pinned by version and digest, run unprivileged with nothing but signatures', () => {
  for (const [file, compose] of COMPOSE) {
    const service = compose.services?.['highlight-clamav'];
    if (service === undefined) continue;
    assert.equal(
      service.image,
      CLAMAV_IMAGE,
      `${file}: one pinned image, version and digest together`,
    );
    assert.match(service.image, /@sha256:[0-9a-f]{64}$/u, file);
    assert.doesNotMatch(service.image, /:(latest|stable)\b/u, file);
    assert.equal(service.build, undefined, file);
    assert.equal(service.user, '1000:1000', `${file}: never root`);
    assert.equal(service.read_only, true, file);
    assert.deepEqual(service.cap_drop, ['ALL'], file);
    assert.deepEqual(service.security_opt, ['no-new-privileges:true'], file);
    assert.equal(service.init, true, file);
    assert.equal(service.restart, 'unless-stopped', file);
    assert.equal(service.env_file, undefined, `${file}: it holds no .env`);
    assert.equal(service.environment, undefined, `${file}: it holds no variable`);
    assert.ok(
      service.mem_limit && service.memswap_limit && service.pids_limit && service.cpus,
      `${file}: limits`,
    );
    assert.equal(service.memswap_limit, service.mem_limit, `${file}: no swap`);
    assert.ok(service.healthcheck?.test, `${file}: the deployer waits for health`);
    assert.deepEqual(
      service.volumes,
      ['highlight-clamav-data:/var/lib/clamav', '../infra/clamav:/etc/claw-clamav:ro'],
      `${file}: signatures and its own configuration, nothing of the platform`,
    );
    assert.deepEqual(service.entrypoint, ['/bin/sh', '/etc/claw-clamav/entrypoint.sh'], file);
  }
  assert.ok(PROD.services['highlight-clamav'], 'production declares the scanner');
  assert.deepEqual(PROD.services['highlight-worker'].depends_on['highlight-clamav'], {
    condition: 'service_healthy',
  });
});

test('development has the scanner as an optional profile on the shared network, with the one explicit skip switch', () => {
  const dev = COMPOSE.get('docker-compose.dev.services.yml');
  assert.deepEqual(dev.services['highlight-clamav'].profiles, ['highlight-scan']);
  assert.deepEqual(networksOf(dev.services['highlight-clamav']), ['claw-network']);
  const env = dev.services['live-service'].environment;
  assert.equal(
    env.HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP,
    '${HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP:-false}',
    'off unless asked',
  );
  // Production gets no such variable, anywhere.
  for (const name of ['live-service', 'highlight-worker']) {
    const service = PROD.services[name];
    assert.equal(
      JSON.stringify(service.environment ?? {}).includes('SCAN_DEV_SKIP'),
      false,
      `${name}: production never carries the development skip switch`,
    );
  }
  assert.doesNotMatch(read('docker/docker-compose.prod.services.yml'), /SCAN_DEV_SKIP/u);
});

test('the worker reaches the database through the relay and the internet through the proxy only', () => {
  const environment = PROD.services['highlight-worker'].environment;
  assert.equal(
    environment.LIVE_DATABASE_URL,
    'postgresql://claw_highlight_worker@highlight-db-relay:5432/${PG_LIVE_DB:-claw_live}',
  );
  assert.equal(environment.HIGHLIGHT_EGRESS_URL, 'http://highlight-egress:3128');
  assert.equal(environment.LIVE_SERVICE_URL, 'https://live-service:4022');
  for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'REDIS_URL', 'RABBITMQ_URL']) {
    assert.equal(environment[name], undefined, name);
  }
  const relay = read(
    'apps/claw-live-service/src/modules/highlights/worker/constants/highlight-db-relay.constants.ts',
  );
  assert.match(relay, /HIGHLIGHT_DB_RELAY_TARGET_HOST = 'pg-live';/u);
  assert.match(relay, /HIGHLIGHT_DB_RELAY_TARGET_PORT = 5432;/u);
});

test('both sidecars hold nothing: no env_file, no environment, no volume, no port, no capability', () => {
  const commands = {
    'highlight-db-relay': ['node', 'dist/highlight-db-relay.main.js'],
    'highlight-egress': ['node', 'dist/highlight-egress.main.js'],
  };
  for (const [name, command] of Object.entries(commands)) {
    const service = PROD.services[name];
    assert.deepEqual(service.command, command, name);
    assert.equal(service.image, 'claw-live-service', name);
    assert.deepEqual(service.build, PROD.services['live-service'].build, name);
    for (const key of ['env_file', 'environment', 'volumes', 'ports', 'network_mode', 'cap_add']) {
      assert.equal(service[key], undefined, `${name}: ${key}`);
    }
    assert.deepEqual(service.cap_drop, ['ALL'], name);
    assert.deepEqual(service.security_opt, ['no-new-privileges:true'], name);
    assert.equal(service.read_only, true, name);
    assert.equal(service.init, true, name);
    assert.ok(service.mem_limit, name);
    assert.ok(service.pids_limit, name);
    assert.ok(service.healthcheck?.test, `${name}: the deployer waits for health`);
    assert.equal(service.restart, 'unless-stopped', name);
    assert.ok(
      readdirSync(repoPath('apps/claw-live-service/src')).includes(
        command[1].replace('dist/', '').replace(/\.js$/u, '.ts'),
      ),
      `${name}: its entry point exists`,
    );
  }
});

test('the worker starts only after its sidecars and the scanner are healthy', () => {
  const dependsOn = PROD.services['highlight-worker'].depends_on;
  for (const name of [
    'highlight-db-relay',
    'highlight-egress',
    'highlight-clamav',
    'live-service',
  ]) {
    assert.deepEqual(dependsOn[name], { condition: 'service_healthy' }, name);
  }
  assert.deepEqual(PROD.services['highlight-db-relay'].depends_on, {
    'pg-live': { condition: 'service_healthy' },
  });
});

test('docker compose renders the merged production project with the same boundary', (t) => {
  if (spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' }).status !== 0) {
    t.skip('docker compose is not available');
    return;
  }
  // The deployer merges the databases and services files into one project. The `${VAR:?}` guards need
  // a value: every name gets the same harmless marker, never a real one.
  const files = ['docker-compose.prod.databases.yml', 'docker-compose.prod.services.yml'];
  const required = new Set(
    files.flatMap((file) =>
      [...read(`docker/${file}`).matchAll(/\$\{([A-Z0-9_]+):\?/gu)].map((match) => match[1]),
    ),
  );
  const dir = mkdtempSync(join(tmpdir(), 'claw-network-render-'));
  try {
    writeFileSync(
      join(dir, '.env'),
      [...required].map((name) => `${name}=render-only`).join('\n') + '\n',
    );
    // Only what rendering needs; the services' own env_file is not read with --no-env-resolution.
    const rendered = spawnSync(
      'docker',
      [
        'compose',
        '--env-file',
        join(dir, '.env'),
        ...files.flatMap((file) => ['-f', repoPath(`docker/${file}`)]),
        'config',
        '--no-env-resolution',
        '--format',
        'json',
      ],
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
    assert.equal(rendered.status, 0, rendered.stderr);
    const merged = JSON.parse(rendered.stdout);
    const workerKeys = Object.keys(merged.services['highlight-worker'].networks).sort();
    assert.deepEqual(workerKeys, ATTACHMENTS['highlight-worker']);
    for (const [key, members] of Object.entries(MEMBERS)) {
      const onIt = Object.entries(merged.services)
        .filter(([, service]) => Object.keys(service.networks ?? {}).includes(key))
        .map(([name]) => name)
        .sort();
      assert.deepEqual(onIt, members, key);
    }
    for (const key of [LINK, EGRESS, SCAN]) {
      assert.equal(merged.networks[key].internal, true, key);
      assert.deepEqual(merged.networks[key].driver_opts, INTERNAL_OPTIONS, key);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
