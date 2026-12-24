#!/usr/bin/env node
// Rehearses the staged rollout of a release that adds a compose network, with real containers in a THROWAWAY project.
// Outage of 2026-12-11: a release gave an existing network a new name, compose could not remove the old one while the
// services of a later stage were still attached, and the services it had already stopped stayed down.
//
// The project is derived from the REAL production compose file: every service without a profile, with its real network
// list, and the real network definitions. The image and command are a stand-in, every name carries a random `netproof-`
// prefix, the address blocks are dropped (they would collide with a running stack), nothing is published, and it is
// all removed at the end. It never touches another project.
//
//   1. "before": the release without convert-worker and its network, everything running
//   2. the rollout in the order of scripts/deploy-prod.sh: worker, then file-service, then the rest
//   3. a rollback to "before", then the same rollout again (the network is still there the second time)
//   4. the negative control: the change that caused the outage must fail here too, or this proof proves nothing
//
// Usage: node scripts/qa/compose-network-rollout-proof.mjs     (exit 0 = every expectation held)

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

import { parse, stringify } from 'yaml';

import { repoPath } from '../../tools/lib/repo.mjs';

const IMAGE = process.env.NETWORK_PROOF_IMAGE ?? 'nginx:alpine';
const PREFIX = `netproof-${randomBytes(3).toString('hex')}`;
const WORKER = 'convert-worker';
const LINK = 'convert-link';
const CALLER = 'file-service';
const OUTAGE = /active endpoints/iu;

const work = mkdtempSync(join(tmpdir(), `${PREFIX}-`));
const production = parse(
  readFileSync(repoPath('docker/docker-compose.prod.services.yml'), 'utf8'),
  { merge: true },
);
const failures = [];

function expect(label, ok, detail = '') {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures.push(label);
}

function docker(...args) {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    timeout: 300_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return { ok: result.status === 0, out: `${result.stdout}`.trim(), err: `${result.stderr}` };
}

const networksOf = (service) =>
  Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {});

/** A release: the real services and networks, with stand-in containers and prefixed names. */
function release(file, { withWorker, changeNetworks = (networks) => networks }) {
  const services = Object.fromEntries(
    Object.entries(production.services)
      .filter(
        ([name, service]) => service.profiles === undefined && (withWorker || name !== WORKER),
      )
      .map(([name, service]) => [
        name,
        {
          image: IMAGE,
          init: true,
          entrypoint: ['sleep', '3600'],
          stop_grace_period: '1s',
          // Every service of a real release gets a new image, so every container is replaced.
          labels: { 'netproof.release': file },
          networks: networksOf(service).filter((key) => withWorker || key !== LINK),
        },
      ]),
  );
  const networks = changeNetworks(
    Object.fromEntries(
      Object.entries(production.networks)
        .filter(([key]) => withWorker || key !== LINK)
        .map(([key, { ipam: _ipam, ...definition }]) => [
          key,
          { ...definition, name: `${PREFIX}-${definition.name}` },
        ]),
    ),
  );
  const path = join(work, `${file}.yml`);
  writeFileSync(path, stringify({ services, networks }));
  return { path, names: Object.keys(services) };
}

const up = (target, services) =>
  docker('compose', '-p', PREFIX, '-f', target.path, 'up', '-d', '--no-deps', ...services);

/** `service -> container id` of the running containers of the throwaway project. */
function running() {
  const { out } = docker(
    'ps',
    '--no-trunc',
    '--filter',
    `label=com.docker.compose.project=${PREFIX}`,
    '--format',
    '{{.Label "com.docker.compose.service"}} {{.ID}}',
  );
  return new Map(
    out
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(' ')),
  );
}

const without = (map, ...names) =>
  JSON.stringify([...map].filter(([name]) => !names.includes(name)).sort());

function rollout(target, label) {
  const start = running();
  const first = up(target, [WORKER]);
  expect(`${label}: the worker and its new network come up`, first.ok, first.err);
  expect(
    `${label}: no other container moved for it`,
    without(running(), WORKER) === without(start, WORKER),
  );
  const beforeCaller = running();
  const second = up(target, [CALLER]);
  expect(`${label}: file-service is recreated on both networks`, second.ok, second.err);
  expect(
    `${label}: no other container moved for file-service`,
    without(running(), CALLER) === without(beforeCaller, CALLER),
  );
  const rest = up(
    target,
    target.names.filter((name) => name !== WORKER && name !== CALLER),
  );
  expect(`${label}: the remaining services are recreated`, rest.ok, rest.err);
  expect(
    `${label}: all ${target.names.length} services run`,
    running().size === target.names.length,
    `running: ${running().size}`,
  );
}

function cleanup() {
  const ids = docker('ps', '-aq', '--filter', `label=com.docker.compose.project=${PREFIX}`).out;
  if (ids !== '') docker('rm', '-f', ...ids.split('\n'));
  const networks = docker('network', 'ls', '-q', '--filter', `name=^${PREFIX}-`).out;
  if (networks !== '') docker('network', 'rm', ...networks.split('\n'));
  rmSync(work, { recursive: true, force: true });
}

try {
  if (!docker('image', 'inspect', IMAGE).ok) docker('pull', IMAGE);
  const shared = docker('network', 'create', `${PREFIX}-claw-network`);
  if (!shared.ok) throw new Error(shared.err);

  const before = release('before', { withWorker: false });
  const after = release('after', { withWorker: true });
  console.log(`${PREFIX}: ${before.names.length} production services, stand-in image ${IMAGE}`);
  const started = up(before, before.names);
  expect('before: the previous release runs', started.ok, started.err);

  rollout(after, 'first rollout');

  const back = up(before, before.names);
  docker('rm', '-f', running().get(WORKER) ?? 'none');
  expect('rollback: the previous release is back', back.ok, back.err);
  expect('rollback: every service runs', running().size === before.names.length);

  rollout(after, 'second rollout');

  const outage = release('outage', {
    withWorker: true,
    changeNetworks: (networks) => ({
      ...networks,
      'highlight-link': {
        ...networks['highlight-link'],
        name: `${networks['highlight-link'].name}-renamed`,
      },
    }),
  });
  const broken = up(outage, ['live-service']);
  expect(
    'negative control: renaming a network that is in use fails a staged rollout',
    !broken.ok && OUTAGE.test(broken.err),
    broken.err || 'it succeeded',
  );
  expect(
    'negative control: and it leaves services down, as on 2026-12-11',
    running().size < outage.names.length,
    `running: ${running().size} of ${outage.names.length}`,
  );
} finally {
  cleanup();
}

console.log(failures.length === 0 ? '\nEvery expectation held.' : `\n${failures.length} failed.`);
process.exit(failures.length === 0 ? 0 : 1);
