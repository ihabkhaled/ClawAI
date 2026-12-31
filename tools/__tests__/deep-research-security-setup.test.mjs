import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The deployment facts Deep research relies on for its own safety, read from the production compose files. What is NOT
// separated yet (one shared RabbitMQ user, one shared Redis password, one env file for the API and the worker) is listed
// in docs/11-runbooks/runbook-deep-research-alerts.md, not asserted here.
const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const services = parse(read('docker/docker-compose.prod.services.yml'), { merge: true }).services;
const databases = parse(read('docker/docker-compose.prod.databases.yml'), { merge: true }).services;

const loopbackOnly = (ports) =>
  (ports ?? []).every((port) => String(port).startsWith('127.0.0.1:'));

test('the research worker has no port, no added privilege and no way to the docker host', () => {
  const worker = services['research-worker'];
  assert.equal(worker.ports, undefined);
  assert.notEqual(worker.privileged, true);
  assert.equal(worker.network_mode, undefined);
  assert.deepEqual(worker.cap_drop, ['ALL']);
  assert.equal(worker.cap_add, undefined);
  assert.ok(worker.security_opt.includes('no-new-privileges:true'));
  assert.doesNotMatch(JSON.stringify(worker.volumes ?? []), /docker\.sock/u);
  assert.ok(worker.mem_limit && worker.pids_limit);
});

test('the research API, Prometheus and the watchdog are not reachable from outside', () => {
  assert.ok(loopbackOnly(services['research-service'].ports));
  assert.ok(loopbackOnly(services.prometheus.ports));
  assert.equal(services['security-watchdog'].ports, undefined);
  assert.doesNotMatch(read('infra/nginx/locations.conf'), /location[^\n]*api\/v1\/metrics/u);
});

test('the stores of research and money listen on loopback only and refuse to start without a password', () => {
  for (const [name, variable] of [
    ['pg-research', 'PG_RESEARCH_PASSWORD'],
    ['pg-auth', 'PG_AUTH_PASSWORD'],
  ]) {
    const store = databases[name];
    assert.ok(loopbackOnly(store.ports), name);
    assert.match(store.environment.POSTGRES_PASSWORD, new RegExp(`^\\$\\{${variable}:\\?`, 'u'));
  }
  assert.ok(loopbackOnly(databases.rabbitmq.ports));
  assert.match(databases.rabbitmq.environment.RABBITMQ_DEFAULT_PASS, /^\$\{RABBITMQ_PASSWORD:\?/u);
  assert.ok(loopbackOnly(databases.redis.ports));
  assert.match(JSON.stringify(databases.redis.command), /--requirepass/u);
});
