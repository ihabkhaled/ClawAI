#!/usr/bin/env node
// Starts and stops the local fixture world and the fake model, in Docker, and wires them to the dev stack.
//   node stack.mjs up                 make certs, the isolated network, the world and the model containers
//   node stack.mjs status             what is running and whether it answers
//   node stack.mjs attach --yes       connect the research containers to the fixture network (see below)
//   node stack.mjs detach --yes       undo attach
//   node stack.mjs down               remove everything this script made (detaches first)
//
// Why a network: the service's address guard refuses private addresses on purpose, and this script never weakens it.
// Instead the fixtures live on an ISOLATED Docker network (`--internal`: no route in or out) whose subnet is an
// address range the guard counts as public. To the guard they are ordinary public hosts; in truth nothing can leave
// that network. Nothing in the product changes, so nothing here can be active in production.
// It only ever creates `dr-e2e-*` things and only connects the containers named in ATTACHABLE. It never stops,
// restarts or rebuilds a shared container, and `attach` needs --yes because it changes a shared container's networks.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allHosts, VENDOR_HOSTS } from './lib/fixtures.mjs';
import { env } from './lib/util.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKTREE = resolve(HERE, '../../..');
const CERT_DIR = resolve(WORKTREE, 'tmp/dr-e2e/certs');
const NETWORK = 'dr-e2e-net';
const CONTROL_NETWORK = 'dr-e2e-ctl';
const SUBNET = env('DR_E2E_SUBNET', '5.6.7.0/24');
const WORLD_IP = env('DR_E2E_WORLD_IP', '5.6.7.10');
const WORLD = 'dr-e2e-world';
const MODEL = 'dr-e2e-model';
const CONTROL_PORT = env('DR_E2E_CONTROL_PORT', '9099');
const MODEL_PORT = env('DR_E2E_MODEL_PORT', '9300');
const IMAGE = env(
  'DR_E2E_IMAGE',
  `node:${readFileSync(resolve(WORKTREE, '.nvmrc'), 'utf8').trim()}-alpine`,
);
const ATTACHABLE = ['claw-research-service', 'claw-research-worker'];
const SHARED_NETWORK = 'claw-network';

const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryDocker = (...args) => {
  try {
    return docker(...args);
  } catch {
    return null;
  }
};
const exists = (kind, name) => tryDocker(kind, 'inspect', name) !== null;
const toDockerPath = (path) => path.replaceAll('\\', '/');

function makeCerts() {
  mkdirSync(CERT_DIR, { recursive: true });
  const cert = resolve(CERT_DIR, 'world.pem');
  const key = resolve(CERT_DIR, 'world-key.pem');
  if (!existsSync(cert) || !existsSync(key)) {
    execFileSync(
      'mkcert',
      ['-cert-file', cert, '-key-file', key, '*.fixture.test', 'fixture.test'],
      { stdio: 'inherit' },
    );
  }
  return { cert, key };
}

function up() {
  makeCerts();
  if (!exists('network', NETWORK))
    docker('network', 'create', '--internal', '--subnet', SUBNET, NETWORK);
  if (!exists('network', CONTROL_NETWORK)) docker('network', 'create', CONTROL_NETWORK);
  if (!exists('container', WORLD)) {
    const aliases = [...allHosts(), ...Object.values(VENDOR_HOSTS)].flatMap((host) => [
      '--network-alias',
      host,
    ]);
    docker(
      'create',
      '--name',
      WORLD,
      '--network',
      NETWORK,
      '--ip',
      WORLD_IP,
      ...aliases,
      '--cpus',
      '1',
      '--memory',
      '768m',
      '--pids-limit',
      '512',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
      '-v',
      `${toDockerPath(HERE)}:/app:ro`,
      '-v',
      `${toDockerPath(CERT_DIR)}:/certs:ro`,
      '-e',
      'HTTP_PORT=80',
      '-e',
      'HTTPS_PORT=443',
      '-e',
      `CONTROL_PORT=${CONTROL_PORT}`,
      '-e',
      'DR_E2E_CERT=/certs/world.pem',
      '-e',
      'DR_E2E_KEY=/certs/world-key.pem',
      '--cap-add',
      'NET_BIND_SERVICE',
      '-p',
      `127.0.0.1:${CONTROL_PORT}:${CONTROL_PORT}`,
      IMAGE,
      'node',
      '/app/world.mjs',
    );
    docker('network', 'connect', CONTROL_NETWORK, WORLD);
  }
  if (!exists('container', MODEL)) {
    docker(
      'create',
      '--name',
      MODEL,
      '--network',
      SHARED_NETWORK,
      '--network-alias',
      'dr-e2e-model',
      '--cpus',
      '0.5',
      '--memory',
      '256m',
      '--pids-limit',
      '128',
      '--read-only',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges:true',
      '-v',
      `${toDockerPath(HERE)}:/app:ro`,
      '-e',
      `PORT=${MODEL_PORT}`,
      '-p',
      `127.0.0.1:${MODEL_PORT}:${MODEL_PORT}`,
      IMAGE,
      'node',
      '/app/fake-model.mjs',
    );
  }
  for (const name of [WORLD, MODEL]) docker('start', name);
  console.log(
    `up: world ${WORLD_IP} on ${NETWORK} (${SUBNET}), control http://127.0.0.1:${CONTROL_PORT}, model http://dr-e2e-model:${MODEL_PORT}/v1 (and 127.0.0.1:${MODEL_PORT})`,
  );
}

function attachedTo(container) {
  const text = tryDocker('inspect', container, '--format', '{{json .NetworkSettings.Networks}}');
  return text !== null && Object.keys(JSON.parse(text)).includes(NETWORK);
}

function attach(confirmed) {
  if (!confirmed) {
    console.log(
      `attach would connect ${ATTACHABLE.join(', ')} to ${NETWORK} (running ones only). Nothing is restarted. Add --yes.`,
    );
    return;
  }
  for (const name of ATTACHABLE) {
    if (tryDocker('inspect', name) === null) continue;
    if (attachedTo(name)) console.log(`${name}: already attached`);
    else {
      docker('network', 'connect', NETWORK, name);
      console.log(`${name}: attached`);
    }
  }
}

function detach(confirmed) {
  if (!confirmed) return console.log('detach needs --yes');
  for (const name of ATTACHABLE) {
    if (tryDocker('inspect', name) !== null && attachedTo(name)) {
      docker('network', 'disconnect', NETWORK, name);
      console.log(`${name}: detached`);
    }
  }
  return undefined;
}

async function status() {
  const rows = [WORLD, MODEL].map(
    (name) => `${name}: ${tryDocker('inspect', name, '--format', '{{.State.Status}}') ?? 'absent'}`,
  );
  console.log(rows.join('\n'));
  for (const name of ATTACHABLE)
    console.log(
      `${name}: ${tryDocker('inspect', name) === null ? 'absent' : attachedTo(name) ? 'attached to the fixture network' : 'not attached'}`,
    );
  for (const [label, url] of [
    ['world', `http://127.0.0.1:${CONTROL_PORT}/health`],
    ['model', `http://127.0.0.1:${MODEL_PORT}/health`],
  ]) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      console.log(`${label} answers: ${res.status} ${await res.text()}`);
    } catch (error) {
      console.log(`${label} answers: no (${error.message})`);
    }
  }
}

function down() {
  detach(true);
  for (const name of [WORLD, MODEL]) if (exists('container', name)) docker('rm', '-f', name);
  for (const net of [NETWORK, CONTROL_NETWORK])
    if (exists('network', net)) tryDocker('network', 'rm', net);
  console.log('down: removed the dr-e2e containers and networks');
}

const [command, ...flags] = process.argv.slice(2);
const yes = flags.includes('--yes');
if (command === 'up') up();
else if (command === 'status') await status();
else if (command === 'attach') attach(yes);
else if (command === 'detach') detach(yes);
else if (command === 'down') down();
else {
  console.log('usage: stack.mjs up | status | attach --yes | detach --yes | down');
  process.exitCode = 2;
}
