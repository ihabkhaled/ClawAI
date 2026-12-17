import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The deep research worker (plan 6.5, S04): research-service's image run a second time with RESEARCH_ROLE=worker, so
// jobs can never slow the API. This pins what makes that safe: one build and one image, an explicit role in every
// compose file (a deploy can never leave jobs with no runner or two kinds of runner), the container's limits, no
// published port, the exact networks research-service has, and the heartbeat health check.

const read = (relative) => readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const PROD = parse(read('docker/docker-compose.prod.services.yml'));
const DEV = parse(read('docker/docker-compose.dev.services.yml'), { merge: true });
const GIB = 1024 ** 3;

const networks = (service) =>
  (Array.isArray(service.networks) ? service.networks : Object.keys(service.networks)).sort();

test('the worker is built exactly like research-service, into ONE named image', () => {
  const api = PROD.services['research-service'];
  const worker = PROD.services['research-worker'];
  assert.ok(api && worker);
  assert.deepEqual(worker.build, api.build);
  assert.equal(api.build.dockerfile, 'apps/claw-research-service/Dockerfile');
  assert.equal(worker.image, 'claw-research-service');
  assert.equal(api.image, worker.image, 'a shared image, so the deployer builds it once');
  assert.equal(worker.container_name, 'claw-research-worker');
  assert.deepEqual(worker.labels, { 'claw.service': 'research-worker' });
  assert.deepEqual(worker.logging, api.logging);
});

test('every compose file sets the role explicitly: api, worker, and all in development', () => {
  assert.equal(PROD.services['research-service'].environment.RESEARCH_ROLE, 'api');
  assert.equal(PROD.services['research-worker'].environment.RESEARCH_ROLE, 'worker');
  assert.equal(DEV.services['research-service'].environment.RESEARCH_ROLE, 'all');
  assert.equal(DEV.services['research-worker'], undefined, 'development runs one container');
});

test('the role is never an .env value: production refuses it unset, so compose must be the one source', () => {
  for (const name of ['.env.example', 'scripts/install.sh', 'scripts/install.ps1']) {
    const text = read(name);
    assert.doesNotMatch(
      text,
      /^RESEARCH_ROLE=/mu,
      `${name} must not set RESEARCH_ROLE: a value in .env would also reach research-service`,
    );
  }
});

test('the worker holds 1 CPU and 2 GB with no extra swap, and nothing it does not need', () => {
  const worker = PROD.services['research-worker'];
  assert.equal(worker.cpus, 1);
  assert.equal(worker.mem_limit, '2g');
  assert.equal(worker.memswap_limit, worker.mem_limit, 'no swap beyond the memory limit');
  assert.ok(worker.pids_limit > 0 && worker.pids_limit <= 512);
  assert.ok(worker.oom_score_adj > 0, 'the kernel kills the worker before the API');
  assert.deepEqual(worker.cap_drop, ['ALL']);
  assert.deepEqual(worker.security_opt, ['no-new-privileges:true']);
  assert.ok(worker.stop_grace_period, 'a deploy gives it time to hand its jobs back');
  assert.equal(worker.init, true);
  assert.equal(worker.ports, undefined, 'no published port');
  assert.equal(worker.privileged, undefined);
  assert.equal(worker.profiles, undefined, 'never optional: without it no job runs');
  // Node stays under the container limit so the memory pause, not the kernel, is what slows it.
  assert.match(worker.environment.NODE_OPTIONS, /--max-old-space-size=1[0-9]{3}$/u);
});

test('the worker is on exactly the networks research-service is on', () => {
  assert.deepEqual(
    networks(PROD.services['research-worker']),
    networks(PROD.services['research-service']),
  );
  assert.ok(!networks(PROD.services['research-worker']).includes('highlight-link'));
});

test('the worker starts only after research-service (which migrates and seeds) is healthy', () => {
  assert.deepEqual(PROD.services['research-worker'].depends_on, {
    'research-service': { condition: 'service_healthy' },
  });
});

test('the worker image ships an entrypoint that never migrates for the worker role', () => {
  const dockerfile = read('apps/claw-research-service/Dockerfile');
  assert.match(dockerfile, /CMD \["sh", "\/app\/docker-entrypoint\.research\.sh"\]/u);
  const entry = read('apps/claw-research-service/docker-entrypoint.prod.sh');
  assert.match(
    entry,
    /worker\)\n {4}echo [^\n]*no migrations[^\n]*\n {4}exec node dist\/main\.js/u,
  );
  assert.match(entry, /api \| all \| ''\)\n {4}exec sh \/app\/docker-entrypoint\.prod\.sh/u);
  assert.match(entry, /exit 64/u, 'an unknown role refuses to start');
});

/** The worker healthcheck's `node -e` code, run with a temp folder as the temp directory. */
function workerHealth(directory) {
  const [kind, binary, flag, code] = PROD.services['research-worker'].healthcheck.test;
  assert.deepEqual([kind, binary, flag], ['CMD', 'node', '-e']);
  return spawnSync(process.execPath, ['-e', code], {
    env: { ...process.env, TMPDIR: directory, TEMP: directory, TMP: directory },
  }).status;
}

test('the worker is healthy only while its heartbeat file is under 60 seconds old', () => {
  const constants = read('apps/claw-research-service/src/app/research-worker.bootstrap.ts');
  assert.match(
    constants,
    /\/tmp\/research-worker\.heartbeat/u,
    'the service writes the file the check reads',
  );
  const dir = mkdtempSync(join(tmpdir(), 'claw-research-heartbeat-'));
  try {
    const file = join(dir, 'research-worker.heartbeat');
    assert.equal(workerHealth(dir), 1, 'no heartbeat yet: unhealthy');
    writeFileSync(file, '');
    assert.equal(workerHealth(dir), 0, 'a fresh heartbeat: healthy');
    const stale = new Date(Date.now() - 61_000);
    utimesSync(file, stale, stale);
    assert.equal(workerHealth(dir), 1, 'a heartbeat older than 60 s: unhealthy');
    assert.ok(statSync(file).isFile());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the 2 GB container is the size the registry default pauses under', () => {
  const settings = read(
    'apps/claw-research-service/src/modules/tunable-settings/settings/deep-worker.settings.ts',
  );
  const pause = Number(
    /key: 'research\.deepWorker\.memoryPauseMb',\s+default: ([\d_]+)/u
      .exec(settings)?.[1]
      .replaceAll('_', ''),
  );
  assert.ok(
    pause > 0 && pause * 1024 ** 2 < 2 * GIB,
    'the pause threshold sits below the container limit',
  );
});
