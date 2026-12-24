import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The container boundary of the file conversion worker. It opens users' files with ffmpeg, qpdf, poppler, tesseract
// and 7-Zip, and nothing authenticates a job except the network it arrives on. So: one internal network, file-service
// as the only other member, no secret, no volume, no port, and hard limits on a host with about 4 GB free. These
// tests read EVERY compose file. Guide: docs/04-backend/service-guide-convert-worker.md.

const read = (relative) => readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const COMPOSE = new Map(
  readdirSync(repoPath('docker'))
    .filter((file) => /^docker-compose\..*\.yml$/u.test(file))
    .map((file) => [file, parse(read(`docker/${file}`), { merge: true })]),
);
const PROD_FILE = 'docker-compose.prod.services.yml';
const DEV_FILE = 'docker-compose.dev.services.yml';
const STACKS = [PROD_FILE, DEV_FILE];
const WORKER = 'convert-worker';
const LINK = 'convert-link';
const LIMITS = {
  cpus: 2,
  mem_limit: '2g',
  memswap_limit: '2g',
  pids_limit: 256,
  oom_score_adj: 800,
  init: true,
  cap_drop: ['ALL'],
  security_opt: ['no-new-privileges:true'],
  tmpfs: ['/tmp:size=512m,mode=1777'],
};

const workerOf = (file) => COMPOSE.get(file).services[WORKER];
const networksOf = (service) =>
  Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {});

test('the worker is declared in the two services files and in no other compose file', () => {
  const declaring = [...COMPOSE].filter(([, compose]) => compose.services?.[WORKER] !== undefined);
  assert.deepEqual(declaring.map(([file]) => file).sort(), [...STACKS].sort());
});

test('the worker network holds exactly the worker and file-service, in every compose file', () => {
  for (const [file, compose] of COMPOSE) {
    const members = Object.entries(compose.services ?? {})
      .filter(([, service]) =>
        networksOf(service).some(
          (key) => key === LINK || compose.networks?.[key]?.name === 'claw-convert-link',
        ),
      )
      .map(([name]) => name)
      .sort();
    assert.deepEqual(members, STACKS.includes(file) ? [WORKER, 'file-service'] : [], file);
  }
});

test('the worker network is internal and gives the Docker host no address', () => {
  for (const file of STACKS) {
    assert.deepEqual(
      COMPOSE.get(file).networks[LINK],
      {
        name: 'claw-convert-link',
        driver: 'bridge',
        internal: true,
        driver_opts: {
          'com.docker.network.bridge.gateway_mode_ipv4': 'isolated',
          'com.docker.network.bridge.inhibit_ipv4': 'true',
        },
      },
      file,
    );
  }
});

test('nothing steps around the boundary: no secret, no port, no volume, no host access', () => {
  for (const file of STACKS) {
    const worker = workerOf(file);
    assert.deepEqual(networksOf(worker), [LINK], file);
    for (const key of [
      'env_file',
      'secrets',
      'configs',
      'ports',
      'network_mode',
      'extra_hosts',
      'links',
      'external_links',
      'dns',
      'privileged',
      'cap_add',
      'devices',
      'pid',
      'ipc',
      'user',
      'depends_on',
      'profiles',
      'deploy',
    ]) {
      assert.equal(worker[key], undefined, `${file}: ${key}`);
    }
  }
  assert.equal(workerOf(PROD_FILE).volumes, undefined, 'production mounts nothing');
  assert.deepEqual(workerOf(PROD_FILE).environment, { CONVERT_WORKER_PORT: '4023' });
  assert.equal(workerOf(PROD_FILE).read_only, true);
  // Development mounts its own source and the repository tools, never .env, certs or a data directory.
  for (const volume of workerOf(DEV_FILE).volumes) {
    assert.match(volume, /^\.\.\/(?:apps\/claw-convert-worker\/|tools:)/u);
  }
});

test('the worker has the same hard limits in production and in development', () => {
  for (const file of STACKS) {
    const worker = workerOf(file);
    for (const [key, expected] of Object.entries(LIMITS)) {
      assert.deepEqual(worker[key], expected, `${file}: ${key}`);
    }
  }
});

test('the smoke script runs the image under exactly the production limits', () => {
  const smoke = read('scripts/qa/convert-worker-smoke.sh');
  const worker = workerOf(PROD_FILE);
  for (const flag of [
    '--init',
    '--read-only',
    `--tmpfs ${worker.tmpfs[0]}`,
    `--cpus ${worker.cpus}`,
    `--memory ${worker.mem_limit}`,
    `--memory-swap ${worker.memswap_limit}`,
    `--pids-limit ${worker.pids_limit}`,
    `--cap-drop ${worker.cap_drop[0]}`,
    `--security-opt ${worker.security_opt[0]}`,
    '--network none',
  ]) {
    assert.ok(smoke.includes(`${flag} `), flag);
  }
});

test('file-service reaches the worker at the port the worker listens on, without depending on it to start', () => {
  const port = /WORKER_DEFAULT_PORT = (\d+)/u.exec(
    read('packages/shared-convert/src/protocol/protocol.constants.ts'),
  )?.[1];
  assert.equal(port, '4023');
  for (const file of STACKS) {
    const fileService = COMPOSE.get(file).services['file-service'];
    assert.equal(fileService.environment.CONVERT_WORKER_URL, `http://${WORKER}:${port}`, file);
    assert.ok(networksOf(fileService).includes('claw-network'), `${file}: keeps the stack network`);
    // Uploads and scans must keep working while conversion is down.
    const dependsOn = fileService.depends_on ?? {};
    assert.ok(!(Array.isArray(dependsOn) ? dependsOn : Object.keys(dependsOn)).includes(WORKER));
    assert.equal(workerOf(file).environment.CONVERT_WORKER_PORT, port, file);
    assert.ok(
      workerOf(file).healthcheck.test.join(' ').includes(`127.0.0.1:${port}/api/v1/health`),
      file,
    );
  }
});

test('production needs nothing new in its .env for the worker', () => {
  const prod = read(`docker/${PROD_FILE}`);
  assert.doesNotMatch(prod, /\$\{CONVERT_/u, 'no value is taken from .env');
  const rules = read('scripts/prod-required-env.manifest')
    .split('\n')
    .filter((line) => !line.startsWith('#'));
  assert.deepEqual(
    rules.filter((line) => /convert/iu.test(line)),
    [],
  );
});

test('no other service is told where the worker is', () => {
  for (const [file, compose] of COMPOSE) {
    for (const [name, service] of Object.entries(compose.services ?? {})) {
      if (name === 'file-service' || name === WORKER) continue;
      assert.doesNotMatch(
        JSON.stringify(service.environment ?? {}),
        /convert-worker/u,
        `${file}: ${name}`,
      );
    }
  }
});

test('the deployer makes the worker healthy ALONE before file-service is recreated', () => {
  const deployer = read('scripts/deploy-prod.sh');
  assert.match(deployer, /^CONVERT_WORKER_SERVICE="convert-worker"$/mu);
  const start = deployer.indexOf('ensure_convert_worker_first() {');
  assert.ok(start > 0);
  const body = deployer.slice(start, deployer.indexOf('\n}\n', start));
  assert.match(body, /compose up -d --no-deps --no-build "\$CONVERT_WORKER_SERVICE"/u);
  assert.match(body, /wait_for_service_health "\$CONVERT_WORKER_SERVICE"/u);
  assert.match(body, /file-service was not recreated/u);
  const call = deployer.indexOf('\n  ensure_convert_worker_first\n');
  assert.ok(call > deployer.indexOf('\n  ensure_highlight_scanner\n'));
  assert.ok(call > 0 && call < deployer.indexOf('\n  ensure_file_service_first\n'));
  assert.match(deployer, /"\$CONVERT_WORKER_RECREATED" = "1"/u, 'the bulk loop skips it');
});
