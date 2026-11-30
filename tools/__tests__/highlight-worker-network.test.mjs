import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The network boundary of the Highlight Studio media worker (ADR-237). The worker runs untrusted decoders and
// yt-dlp, so its container must have NO route to the shared Docker network, to a datastore, to the Docker host or
// to the internet. It sits on two internal networks that leave the host without an address, and reaches exactly:
// live-service (the worker gateway), highlight-db-relay (one TCP target: pg-live:5432) and highlight-egress (the
// public-address-only forward proxy). These tests read EVERY compose file, so putting the worker back on a shared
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
/** The worker's networks and who else may be on each one. A new member is a security review. */
const MEMBERS = {
  [LINK]: ['highlight-db-relay', 'highlight-worker', 'live-service'],
  [EGRESS]: ['highlight-egress', 'highlight-worker'],
  [UPLINK]: ['highlight-egress'],
};
/** What each service of the boundary is attached to. */
const ATTACHMENTS = {
  'highlight-worker': [EGRESS, LINK],
  'highlight-db-relay': ['claw-network', LINK],
  'highlight-egress': [EGRESS, UPLINK],
  'live-service': ['claw-network', LINK],
};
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

test('the worker is on its two internal networks and nothing else, never the shared one', () => {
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
  for (const key of [LINK, EGRESS]) {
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

test('the worker starts only after the two sidecars are healthy', () => {
  const dependsOn = PROD.services['highlight-worker'].depends_on;
  for (const name of ['highlight-db-relay', 'highlight-egress', 'live-service']) {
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
    for (const key of [LINK, EGRESS]) {
      assert.equal(merged.networks[key].internal, true, key);
      assert.deepEqual(merged.networks[key].driver_opts, INTERNAL_OPTIONS, key);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
