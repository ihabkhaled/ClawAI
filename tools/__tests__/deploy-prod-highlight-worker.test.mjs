import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// What the Highlight Studio launch deploys (2026-11-29): one image (apps/claw-live-service/Dockerfile, image
// claw-live-service) run as two production containers, live-service (LIVE_ROLE=api) and a boxed-in highlight-worker
// (LIVE_ROLE=highlight-worker), plus the nginx routes, the image's fonts and encoder checks, and the entrypoint rule
// that only the API container migrates and seeds. scripts/deploy-prod.sh plans both containers and builds the image
// once (deploy-prod.test.mjs); this file pins the files that rule relies on. Runbook:
// docs/11-runbooks/runbook-highlight-worker.md.

const read = (relative) => readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const toBashPath = (path) => path.replaceAll('\\', '/');
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

const PROD = parse(read('docker/docker-compose.prod.services.yml'));
const DEV = parse(read('docker/docker-compose.dev.services.yml'));
const HEARTBEAT = '/var/lib/claw-highlights/work/.heartbeat';
const WORK_MOUNT = 'highlight-work-data:/var/lib/claw-highlights/work';
const CLIPS_MOUNT = 'highlight-clips-data:/var/lib/claw-highlights/clips';
const UPLOAD_MOUNT = 'highlight-upload-data:/var/lib/claw-highlights/uploads';

// --- compose ---------------------------------------------------------------------------------------------------
test('production builds live-service and highlight-worker exactly alike, into ONE named image', () => {
  const live = PROD.services['live-service'];
  const worker = PROD.services['highlight-worker'];
  assert.ok(live && worker, 'both production services are declared');
  assert.deepEqual(worker.build, live.build, 'the worker is built exactly like live-service');
  assert.equal(live.build.dockerfile, 'apps/claw-live-service/Dockerfile');
  assert.equal(live.image, 'claw-live-service');
  assert.equal(worker.image, 'claw-live-service', 'a shared image, so the deployer builds it once');
  assert.equal(live.environment.LIVE_ROLE, 'api');
  assert.equal(worker.environment.LIVE_ROLE, 'highlight-worker');
  assert.equal(worker.container_name, 'claw-highlight-worker');
  assert.deepEqual(worker.labels, { 'claw.service': 'highlight-worker' });
  assert.deepEqual(worker.logging, live.logging, 'the production logging anchor');
  assert.equal(worker.logging.options.labels, 'claw.service');
  // The video downloader serves the API container only: the worker runs yt-dlp inside its own box.
  const { 'video-downloader': downloader, ...shared } = live.depends_on;
  assert.deepEqual(downloader, { condition: 'service_started' });
  assert.deepEqual(worker.depends_on, {
    ...shared,
    // live-service migrates and writes the worker's database role before it listens.
    'live-service': { condition: 'service_healthy' },
    // The worker's only routes to its database and to the internet (highlight-worker-network.test.mjs).
    'highlight-db-relay': { condition: 'service_healthy' },
    'highlight-egress': { condition: 'service_healthy' },
    // The upload scanner (ADR-259): the isolated check scans every uploaded video before it probes it.
    'highlight-clamav': { condition: 'service_healthy' },
  });
});

test('the worker is boxed in: CPU, memory without swap, processes, no capabilities, no port', () => {
  const live = PROD.services['live-service'];
  const worker = PROD.services['highlight-worker'];
  assert.equal(worker.cpus, 2);
  assert.equal(worker.mem_limit, '3g');
  assert.equal(worker.memswap_limit, worker.mem_limit, 'memswap equal to memory: no swap');
  assert.equal(worker.pids_limit, 256);
  assert.equal(worker.init, true);
  assert.deepEqual(worker.cap_drop, ['ALL']);
  assert.ok(worker.security_opt.includes('no-new-privileges:true'));
  assert.equal(
    worker.oom_score_adj,
    500,
    'the first container the kernel kills under memory pressure',
  );
  assert.equal(worker.stop_grace_period, '30s');
  assert.equal(worker.ports, undefined, 'no published port, no nginx route, no certificate name');
  assert.equal(
    live.environment.JWT_SECRET,
    undefined,
    'live-service keeps the secret from .env (it keys the session close token)',
  );
  assert.equal(
    live.environment.ENCRYPTION_KEY,
    undefined,
    'live-service keeps the at-rest key from .env',
  );
  assert.equal(live.env_file, '../.env');
});

// --- isolation (ADR-237): the container that decodes untrusted media holds no platform secret ------------------------
/** Everything the worker is given. A new name here is a security review: what does it open? */
const WORKER_ENVIRONMENT = [
  'HIGHLIGHT_EGRESS_URL',
  'HIGHLIGHT_WORKER_TOKEN',
  'LIVE_ALLOW_HTTP_SOURCES',
  'LIVE_DATABASE_URL',
  'LIVE_ROLE',
  'LIVE_SERVICE_URL',
  'NODE_ENV',
  'NODE_EXTRA_CA_CERTS',
];

test('the worker gets an explicit environment: no env_file, and exactly the listed variables', () => {
  const worker = PROD.services['highlight-worker'];
  assert.equal(worker.env_file, undefined, 'an env_file would hand it every platform secret');
  // The one thing it may inherit is the Node version: a build arg, never environment.
  assert.deepEqual(worker.extends, { file: 'node-runtime.yml', service: 'node-runtime' });
  const inherited = parse(readFileSync(repoPath('docker/node-runtime.yml'), 'utf8')).services;
  assert.deepEqual(Object.keys(inherited['node-runtime']), ['build']);
  assert.deepEqual(Object.keys(inherited['node-runtime'].build), ['args']);
  assert.deepEqual(Object.keys(inherited['node-runtime'].build.args), ['NODE_VERSION']);
  assert.deepEqual(Object.keys(worker.environment).sort(), WORKER_ENVIRONMENT);
  const interpolated = [...JSON.stringify(worker.environment).matchAll(/\$\{([A-Z0-9_]+)/gu)].map(
    (match) => match[1],
  );
  assert.deepEqual(
    interpolated.sort(),
    ['HIGHLIGHT_WORKER_TOKEN', 'PG_LIVE_DB'],
    'only its own token and the database NAME come from .env',
  );
});

test('the worker connects as the restricted database role with no password in the compose file', () => {
  const url = PROD.services['highlight-worker'].environment.LIVE_DATABASE_URL;
  assert.equal(
    url,
    'postgresql://claw_highlight_worker@highlight-db-relay:5432/${PG_LIVE_DB:-claw_live}',
  );
  assert.equal(
    PROD.services['highlight-worker'].environment.LIVE_SERVICE_URL,
    'https://live-service:4022',
  );
});

test('the worker mounts the public root only, never the shared TLS private key', () => {
  const mounts = PROD.services['highlight-worker'].volumes;
  // The uploaded video files are mounted READ-ONLY: the worker copies one and never changes an upload.
  assert.deepEqual(mounts, [
    '../certs/rootCA.pem:/certs/rootCA.pem:ro',
    WORK_MOUNT,
    CLIPS_MOUNT,
    `${UPLOAD_MOUNT}:ro`,
  ]);
});

test('every name the service refuses in the worker is a name compose never gives it', () => {
  const source = read(
    'apps/claw-live-service/src/common/constants/highlight-worker-access.constants.ts',
  );
  const list = /HIGHLIGHT_WORKER_FORBIDDEN_ENV: readonly string\[\] = \[([^\]]+)\]/u.exec(source);
  assert.ok(list, 'the forbidden list');
  const forbidden = [...list[1].matchAll(/'([A-Z0-9_]+)'/gu)].map((match) => match[1]);
  for (const name of [
    'INTER_SERVICE_AUTH_TOKEN',
    'JWT_SECRET',
    'ENCRYPTION_KEY',
    'REDIS_URL',
    'RABBITMQ_URL',
  ]) {
    assert.ok(forbidden.includes(name), `${name} must be refused at boot`);
  }
  for (const name of forbidden) {
    assert.ok(!WORKER_ENVIRONMENT.includes(name), `${name} reaches the worker`);
  }
});

test('docker compose itself renders the worker with none of the shared secrets', (t) => {
  const version = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
  if (version.status !== 0) {
    t.skip('docker compose is not available');
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), 'claw-worker-render-'));
  try {
    // An .env holding a marker for every shared secret, none of them real.
    const marker = `render-marker-${process.pid}`;
    const names = [
      'INTER_SERVICE_AUTH_TOKEN',
      'JWT_SECRET',
      'ENCRYPTION_KEY',
      'PG_LIVE_PASSWORD',
      'REDIS_PASSWORD',
      'RABBITMQ_PASSWORD',
      'LIVE_DATABASE_URL',
    ];
    mkdirSync(join(dir, 'docker'));
    writeFileSync(
      join(dir, '.env'),
      `${names.map((name) => `${name}=${marker}-${name}`).join('\n')}\nHIGHLIGHT_WORKER_TOKEN=worker-only\n`,
    );
    const worker = PROD.services['highlight-worker'];
    writeFileSync(
      join(dir, 'docker', 'compose.yml'),
      JSON.stringify({
        services: { 'highlight-worker': { image: 'x', environment: worker.environment } },
      }),
    );
    const rendered = spawnSync(
      'docker',
      [
        'compose',
        '--env-file',
        join(dir, '.env'),
        '-f',
        join(dir, 'docker', 'compose.yml'),
        'config',
        '--format',
        'json',
      ],
      // The shell's own variables win over the .env file, so none of these may come from it.
      {
        encoding: 'utf8',
        env: Object.fromEntries(
          Object.entries(process.env).filter(
            ([name]) => ![...names, 'HIGHLIGHT_WORKER_TOKEN', 'PG_LIVE_DB'].includes(name),
          ),
        ),
      },
    );
    assert.equal(rendered.status, 0, rendered.stderr);
    const environment = JSON.parse(rendered.stdout).services['highlight-worker'].environment;
    assert.equal(environment.HIGHLIGHT_WORKER_TOKEN, 'worker-only');
    assert.ok(!JSON.stringify(environment).includes(marker), 'a shared secret reached the worker');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the installers and the env example know the worker token', () => {
  assert.match(read('.env.example'), /^HIGHLIGHT_WORKER_TOKEN=$/mu);
  for (const installer of ['scripts/install.sh', 'scripts/install.ps1']) {
    const source = read(installer);
    assert.match(source, /^HIGHLIGHT_WORKER_TOKEN=\$\{?[A-Za-z_]+\}?$/mu, installer);
  }
});

test('the work volume is the worker only, the clips volume is shared, and both are declared', () => {
  const live = PROD.services['live-service'];
  const worker = PROD.services['highlight-worker'];
  assert.ok(worker.volumes.includes(WORK_MOUNT));
  assert.ok(worker.volumes.includes(CLIPS_MOUNT));
  assert.ok(live.volumes.includes(CLIPS_MOUNT), 'live-service serves the clips the worker writes');
  assert.ok(live.volumes.includes(UPLOAD_MOUNT), 'live-service writes the uploaded video files');
  assert.ok(worker.volumes.includes(`${UPLOAD_MOUNT}:ro`), 'the worker only reads them');
  assert.ok(!live.volumes.includes(WORK_MOUNT), 'sources and frames stay in the worker');
  for (const compose of [PROD, DEV]) {
    assert.ok('highlight-work-data' in compose.volumes);
    assert.ok('highlight-clips-data' in compose.volumes);
    assert.ok('highlight-upload-data' in compose.volumes);
  }
});

test('development keeps ONE live container that runs everything, with both volumes', () => {
  const live = DEV.services['live-service'];
  assert.equal(live.environment.LIVE_ROLE, 'all');
  assert.ok(live.volumes.includes(WORK_MOUNT));
  assert.ok(live.volumes.includes(CLIPS_MOUNT));
  assert.ok(live.volumes.includes(UPLOAD_MOUNT));
  for (const name of readdirSync(repoPath('docker')).filter((file) =>
    /^docker-compose\..*\.yml$/u.test(file),
  )) {
    if (name === 'docker-compose.prod.services.yml') continue;
    assert.equal(
      parse(read(`docker/${name}`)).services?.['highlight-worker'],
      undefined,
      `${name} must not run a second worker`,
    );
  }
});

/** The worker healthcheck's own `node -e` code, run against `heartbeatPath` instead of the real one. */
function workerHealth(heartbeatPath) {
  const [kind, binary, flag, code] = PROD.services['highlight-worker'].healthcheck.test;
  assert.deepEqual([kind, binary, flag], ['CMD', 'node', '-e']);
  assert.ok(code.includes(HEARTBEAT), 'the healthcheck reads the heartbeat file');
  const result = spawnSync(process.execPath, [
    '-e',
    code.replace(HEARTBEAT, toBashPath(heartbeatPath)),
  ]);
  return result.status;
}

test('the worker is healthy only while its heartbeat file is under 60 seconds old', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claw-heartbeat-'));
  try {
    const file = join(dir, '.heartbeat');
    assert.equal(workerHealth(file), 1, 'no heartbeat yet: unhealthy');
    writeFileSync(file, '');
    assert.equal(workerHealth(file), 0, 'a fresh heartbeat: healthy');
    const stale = new Date(Date.now() - 61_000);
    utimesSync(file, stale, stale);
    assert.equal(workerHealth(file), 1, 'a heartbeat older than 60 s: unhealthy');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const check = PROD.services['highlight-worker'].healthcheck;
  assert.ok(check.start_period, 'a boot that waits for live-service tables needs a start period');
});

/** The deployer's plan for one changed file, against the REAL production compose. */
function planFor(changedFile) {
  const root = mkdtempSync(join(tmpdir(), 'claw-plan-highlight-'));
  try {
    mkdirSync(join(root, 'docker'), { recursive: true });
    mkdirSync(join(root, '.ai', 'manifests'), { recursive: true });
    writeFileSync(
      join(root, 'docker', 'docker-compose.prod.services.yml'),
      read('docker/docker-compose.prod.services.yml'),
    );
    writeFileSync(
      join(root, '.ai', 'manifests', 'workspace-dependency-graph.json'),
      '{"edges":[]}\n',
    );
    writeFileSync(join(root, 'changed.txt'), `${changedFile}\n`);
    const result = spawnSync(
      bashBinary,
      [
        'scripts/deploy-prod.sh',
        '--plan',
        '--changed-files',
        toBashPath(join(root, 'changed.txt')),
      ],
      {
        cwd: repoPath(),
        encoding: 'utf8',
        env: {
          ...process.env,
          CLAW_DEPLOY_ROOT: toBashPath(root),
          CLAW_LOCAL_AI: 'false',
          CLAW_SCRAPER_PROFILES: '',
        },
      },
    );
    const output = `${result.stdout}${result.stderr}`.replaceAll('\r', '');
    assert.equal(result.status, 0, output);
    return output;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('the deployer plans every container of the image from the REAL production compose and builds it once', () => {
  const output = planFor('apps/claw-live-service/src/main.ts');
  // `scraper-egress` is always on since 2026-12-12 (the headless browser needs it), so it rides this image.
  assert.match(
    output,
    /services:\n {2}live-service\n {2}video-downloader\n {2}highlight-db-relay\n {2}highlight-egress\n {2}highlight-worker\n {2}scraper-egress\n/u,
  );
  assert.match(output, /builds:\n {2}live-service\nshared images:\n/u);
  assert.match(
    output,
    / {2}claw-live-service: live-service video-downloader highlight-db-relay highlight-egress highlight-worker scraper-egress\n/u,
  );
});

test('research-service, its deep research worker and its headless browser are one image, planned and built once (ADR-292)', () => {
  const output = planFor('apps/claw-research-service/src/main.ts');
  assert.match(output, /builds:\n {2}research-service\nshared images:\n/u);
  assert.match(
    output,
    / {2}claw-research-service: research-service research-worker research-browser\n/u,
  );
});

test('the deployer makes the upload scanner healthy BEFORE it recreates any application container (ADR-259)', () => {
  const deployer = read('scripts/deploy-prod.sh');
  // The scanner's configuration directory maps to its service, so a change there recreates it.
  assert.match(deployer, /^ {2}'infra\/clamav\|highlight-clamav'$/mu);
  // The scanner is an image-only service: `compose up --no-deps` never waits for a depends_on, and image-only
  // services used to be created after every application container. One function brings it up and waits for it.
  const start = deployer.indexOf('ensure_highlight_scanner() {');
  assert.ok(start > 0, 'the deployer has a step that makes the scanner healthy first');
  const body = deployer.slice(start, deployer.indexOf('\n}\n', start));
  assert.match(
    body,
    /wait_for_service_health "\$HIGHLIGHT_SCANNER_SERVICE"/u,
    'bounded health wait',
  );
  assert.match(body, /--force-recreate/u, 'a changed configuration is recreated, never restarted');
  assert.match(
    body,
    /--no-recreate/u,
    'a running scanner is left alone when only the worker moves',
  );
  assert.match(body, /did not become healthy/u, 'a clear failure');
  assert.match(body, /No application container was recreated/u);
  // Bounded: no loop of its own, only the deployer's health wait (CLAW_DEPLOY_HEALTH_TIMEOUT, crash-loop fail-fast).
  assert.doesNotMatch(body, /\b(?:while|until)\b/u, 'no polling loop of its own');
  assert.match(deployer, /^HIGHLIGHT_SCANNER_SERVICE="highlight-clamav"$/mu);
  assert.match(deployer, /^HIGHLIGHT_WORKER_SERVICE="highlight-worker"$/mu);
  // It runs after the build and before the first application container is recreated (bulk or rolling).
  const call = deployer.indexOf('\n  ensure_highlight_scanner\n');
  assert.ok(call > 0, 'the step is called');
  assert.ok(
    call > deployer.indexOf('if ! build_services; then'),
    'after the build, so a failed build touches nothing',
  );
  assert.ok(call < deployer.indexOf('rolling_recreate_service "$svc"'), 'before a rolling replace');
  assert.ok(
    call < deployer.indexOf('compose up -d --no-deps --no-build "${BULK_SERVICES[@]}"'),
    'before the bulk recreate',
  );
  // The scanner is not recreated a second time with the other image-only services, and the health loop still sees it.
  assert.match(deployer, /OTHER_IMAGE_SERVICES/u);
  assert.match(
    deployer,
    /compose up -d --no-deps --no-build --force-recreate "\$\{OTHER_IMAGE_SERVICES\[@\]\}"/u,
  );
  assert.match(
    deployer,
    /for svc in "\$\{PLAN_SERVICES\[@\]\}" "\$\{PLAN_IMAGE_SERVICES\[@\]\}"; do/u,
  );
  // The names the deployer waits on are the compose names.
  assert.ok(PROD.services['highlight-clamav'] && PROD.services['highlight-worker']);
  assert.equal(PROD.services['highlight-clamav'].image.startsWith('clamav/clamav-debian:'), true);
});

test('the deployer makes file-service healthy ALONE before any caller of its scan route is recreated (ADR-262)', () => {
  const deployer = read('scripts/deploy-prod.sh');
  assert.match(deployer, /^FILE_SERVICE="file-service"$/mu);
  const start = deployer.indexOf('ensure_file_service_first() {');
  assert.ok(start > 0, 'the deployer has a step that makes file-service healthy first');
  const body = deployer.slice(start, deployer.indexOf('\n}\n', start));
  // Alone: one named service, no other service in the same compose command.
  assert.match(body, /compose up -d --no-deps --no-build "\$FILE_SERVICE"/u, 'file-service alone');
  assert.match(body, /wait_for_service_health "\$FILE_SERVICE"/u, 'the deployer own bounded wait');
  assert.doesNotMatch(body, /\b(?:while|until)\b/u, 'no polling loop of its own');
  assert.match(body, /No caller was recreated/u, 'a clear failure that names what was not touched');
  assert.match(body, /did not become healthy/u);
  // A replicated file-service keeps the rolling path (a plain `up` would recreate every replica together).
  assert.match(body, /-gt 1/u, 'a scaled service is left to the rolling replace');
  // It runs after the build and the scanner step and before every other application container (rolling or bulk).
  const call = deployer.indexOf('\n  ensure_file_service_first\n');
  assert.ok(call > 0, 'the step is called');
  assert.ok(
    call > deployer.indexOf('\n  ensure_highlight_scanner\n'),
    'after the scanner is healthy',
  );
  assert.ok(call < deployer.indexOf('rolling_recreate_service "$svc"'), 'before a rolling replace');
  assert.ok(
    call < deployer.indexOf('compose up -d --no-deps --no-build "${BULK_SERVICES[@]}"'),
    'before the bulk recreate that carries live, plugin and workspace',
  );
  // The bulk loop does not recreate it a second time.
  assert.match(deployer, /FILE_SERVICE_RECREATED/u);
  // Its callers exist and are single-replica containers of this compose file: the bulk path would start them together.
  for (const caller of ['live-service', 'plugin-service', 'workspace-service']) {
    assert.ok(PROD.services[caller], `${caller} is a production service`);
  }
  assert.ok(PROD.services['file-service'], 'file-service is a production service');
  assert.equal(PROD.services['file-service'].deploy, undefined, 'file-service is single-replica');
});

test('the deployer only WARNS about stale scanner signatures after a release, and never fails on it', () => {
  const deployer = read('scripts/deploy-prod.sh');
  const start = deployer.indexOf('warn_stale_scanner_signatures() {');
  assert.ok(start > 0, 'the deployer checks the scanner signature age');
  const body = deployer.slice(start, deployer.indexOf('\n}\n', start));
  assert.match(body, /daily\.c\*/u);
  assert.match(body, /-mtime -2/u, 'two days');
  assert.match(body, /WARNING/u);
  assert.doesNotMatch(body, /\bdie\b|exit 1/u, 'a warning, never a failure');
  const call = deployer.indexOf('\n  warn_stale_scanner_signatures\n');
  assert.ok(call > deployer.indexOf('health verification failed'), 'after the health verification');
  assert.ok(call < deployer.indexOf('record_deployment "$new_sha" "${PLAN_SERVICES[*]}'));
});

// --- entrypoints ---------------------------------------------------------------------------------------------------
/**
 * Runs an entrypoint with `node`, `npm` and `npx` replaced by stubs that only record their arguments. `rebase` maps
 * the image's /app to the temp directory. Returns the exit status and the recorded commands, in order.
 */
function runEntrypoint(relative, role, { rebase = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'claw-entry-'));
  try {
    const bin = join(dir, 'bin');
    const log = join(dir, 'commands.log');
    mkdirSync(bin);
    mkdirSync(join(dir, 'src', 'generated', 'prisma'), { recursive: true });
    for (const tool of ['node', 'npm', 'npx']) {
      writeFileSync(
        join(bin, tool),
        `#!/bin/sh\nprintf '%s\\n' "${tool} $*" >>"${toBashPath(log)}"\n`,
      );
      chmodSync(join(bin, tool), 0o755);
    }
    writeFileSync(
      join(dir, 'docker-entrypoint.prod.sh'),
      `#!/bin/sh\nprintf '%s\\n' "shared-prisma-entrypoint" >>"${toBashPath(log)}"\n`,
    );
    let script = read(relative);
    if (rebase) script = script.replaceAll('/app', toBashPath(dir));
    writeFileSync(join(dir, 'entrypoint.sh'), script);
    const result = spawnSync(
      bashBinary,
      [
        '-c',
        'bin="$1"; command -v cygpath >/dev/null 2>&1 && bin="$(cygpath -u "$bin")"; cd "$2" && PATH="$bin:$PATH" sh ./entrypoint.sh',
        'bash',
        toBashPath(bin),
        toBashPath(dir),
      ],
      { encoding: 'utf8', env: { ...process.env, LIVE_ROLE: role } },
    );
    const commands = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    return { status: result.status, commands, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('production: only api, all or an unset role migrates and seeds; the worker starts node directly', () => {
  const entry = 'apps/claw-live-service/docker-entrypoint.prod.sh';
  for (const role of ['api', 'all', '']) {
    const run = runEntrypoint(entry, role, { rebase: true });
    assert.equal(run.status, 0, run.output);
    assert.deepEqual(run.commands, ['shared-prisma-entrypoint'], `LIVE_ROLE='${role}'`);
  }
  const worker = runEntrypoint(entry, 'highlight-worker', { rebase: true });
  assert.equal(worker.status, 0, worker.output);
  assert.deepEqual(worker.commands, ['node dist/main.js'], 'no migrate, no seed');
  const unknown = runEntrypoint(entry, 'api-and-worker', { rebase: true });
  assert.equal(unknown.status, 64, 'an unknown role refuses to start');
  assert.deepEqual(unknown.commands, []);
});

test('development: the same rule, and the dev server is exec-ed so signals reach it', () => {
  const entry = 'apps/claw-live-service/docker-entrypoint.dev.sh';
  const all = runEntrypoint(entry, 'all');
  assert.equal(all.status, 0, all.output);
  assert.deepEqual(all.commands, [
    'npm run prisma:generate',
    'npx prisma7 migrate deploy',
    'node prisma/seeders/live-policy.seeder.cjs',
    'npm run dev',
  ]);
  const worker = runEntrypoint(entry, 'highlight-worker');
  assert.equal(worker.status, 0, worker.output);
  assert.deepEqual(worker.commands, ['npm run prisma:generate', 'npm run dev']);
  for (const role of ['api', '']) {
    const run = runEntrypoint(entry, role);
    assert.equal(run.status, 0, run.output);
    assert.ok(run.commands.includes('npx prisma7 migrate deploy'), `LIVE_ROLE='${role}' migrates`);
  }
  const unknown = runEntrypoint(entry, 'api-and-worker');
  assert.equal(unknown.status, 64, 'an unknown role refuses to start, before any migration');
  assert.deepEqual(unknown.commands, []);
  assert.match(read(entry), /^exec npm run dev$/mu);
});

test('the production image starts through the role-aware live entrypoint', () => {
  const dockerfile = read('apps/claw-live-service/Dockerfile');
  assert.match(
    dockerfile,
    /^COPY apps\/claw-live-service\/docker-entrypoint\.prod\.sh \/app\/docker-entrypoint\.live\.sh$/mu,
  );
  assert.match(dockerfile, /^CMD \["sh", "\/app\/docker-entrypoint\.live\.sh"\]$/mu);
  assert.match(
    read('apps/claw-live-service/docker-entrypoint.prod.sh'),
    /exec sh \/app\/docker-entrypoint\.prod\.sh/u,
  );
});

// --- images ----------------------------------------------------------------------------------------------------------
/** The last stage of a Dockerfile with comments dropped and `\` continuations folded onto one line. */
function finalStage(source) {
  const stages = [...source.matchAll(/^FROM /gmu)].map((match) => match.index);
  assert.ok(stages.length > 0, 'a Dockerfile has a FROM');
  return source
    .slice(stages.at(-1))
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')
    .replaceAll(/\\\n/gu, ' ');
}

const UI_LOCALES = readdirSync(repoPath('apps/claw-frontend/src/lib/i18n/locales'))
  .filter((file) => /^[a-z]{2}\.ts$/u.test(file))
  .map((file) => file.slice(0, 2))
  .sort();

for (const relative of [
  'apps/claw-live-service/Dockerfile',
  'apps/claw-live-service/Dockerfile.dev',
]) {
  test(`${relative}: fonts for every caption language, and the build fails without the encoders and filters`, () => {
    const stage = finalStage(read(relative));
    assert.match(stage, /apt-get install[^\n]*\bfontconfig fonts-noto-core fonts-noto-cjk\b/u);
    const touch = stage.indexOf('touch -c -d "@$(date +%s)"');
    const cache = stage.indexOf('fc-cache -f');
    assert.ok(touch > -1 && cache > touch, 'whole-second font directory times BEFORE fc-cache');
    assert.match(stage, /for encoder in libx264 aac; do/u);
    assert.match(
      stage,
      /for filter in ass scdet ebur128 silencedetect loudnorm boxblur overlay thumbnail; do/u,
    );
    const languages = /for lang in ([a-z -]+); do/u.exec(stage)?.[1].split(' ').sort();
    const expected = UI_LOCALES.map((locale) => (locale === 'zh' ? 'zh-cn' : locale)).sort();
    assert.equal(UI_LOCALES.length, 13, 'the 13 UI languages');
    assert.deepEqual(languages, expected, 'the build proves a font for every UI language');
    assert.match(
      stage,
      /mkdir -p \/var\/lib\/claw-highlights\/work \/var\/lib\/claw-highlights\/clips/u,
    );
  });
}

test('the production image creates the highlight directories nestjs-owned BEFORE it drops to the user', () => {
  const stage = finalStage(read('apps/claw-live-service/Dockerfile'));
  const create = stage.indexOf(
    'mkdir -p /var/lib/claw-highlights/work /var/lib/claw-highlights/clips',
  );
  const own = stage.indexOf('chown -R nestjs:nestjs /var/lib/claw-highlights');
  const user = stage.indexOf('\nUSER nestjs');
  assert.ok(create > -1 && own > create && user > own);
});

// --- nginx -------------------------------------------------------------------------------------------------------------
/** Every `{ ... }` block with its head and its OWN lines (nested blocks excluded). */
function blocks(text) {
  const result = [];
  const stack = [];
  for (const line of text.split('\n')) {
    const code = line.replace(/#.*$/u, '');
    if (/\{\s*$/u.test(code)) stack.push({ head: code.trim().replace(/\s*\{$/u, ''), lines: [] });
    else if (/^\s*\}/u.test(code)) result.push(stack.pop());
    else if (stack.length > 0) stack.at(-1).lines.push(code.trim());
  }
  return result.filter(Boolean);
}

const STREAM = 'location ~ ^/api/v1/highlights/jobs/[^/]+/stream$';
const MEDIA = 'location ~ ^/api/v1/highlights/media/';
const PREFIX = 'location /api/v1/highlights/';

for (const relative of [
  'infra/nginx/locations.conf',
  'infra/nginx/nginx.distributed.conf.template',
]) {
  const text = read(relative);
  const find = (head) => {
    const block = blocks(text).find((candidate) => candidate.head === head);
    assert.ok(block, `${relative}: ${head} is missing`);
    return block.lines.join('\n');
  };

  test(`${relative}: the highlight stream and media regexes come before the prefix`, () => {
    const stream = text.indexOf(`${STREAM} {`);
    const media = text.indexOf(`${MEDIA} {`);
    const prefix = text.indexOf(`${PREFIX} {`);
    assert.ok(stream > -1 && media > -1 && prefix > -1);
    assert.ok(stream < prefix && media < prefix);
    assert.match(
      find(PREFIX),
      /^client_max_body_size 256k;$/mu,
      'small JSON, above the service 100 KB',
    );
  });

  test(`${relative}: the job stream is unbuffered Server-Sent Events with restated headers`, () => {
    const body = find(STREAM);
    // The distributed template sets HTTP/1.1 once for the whole server block; locations.conf per location.
    const http11 = relative.endsWith('.template') ? text : body;
    assert.match(http11, /^\s*proxy_http_version 1\.1;$/mu);
    for (const line of [
      'proxy_set_header Connection "";',
      'proxy_read_timeout 86400;',
      'proxy_buffering off;',
      'proxy_cache off;',
    ]) {
      assert.ok(body.includes(line), line);
    }
    assert.match(body, /^proxy_set_header X-Real-IP\s+\$remote_addr;$/mu);
    assert.doesNotMatch(body, /limit_req\s/u, 'a stream is one request');
  });

  test(`${relative}: a throttled media request never logs its token either`, () => {
    // The server-wide 429 page logs the request line, and here the path is the token.
    assert.match(find(MEDIA), /^error_page 429 @claw_429_media;$/mu);
    const body = find('location @claw_429_media');
    assert.match(body, /^access_log \/var\/log\/nginx\/access\.log claw_media;$/mu);
    assert.match(body, /^error_log \/var\/log\/nginx\/error\.log crit;$/mu);
    assert.ok(body.includes('add_header Retry-After $claw_retry_after always;'));
  });

  test(`${relative}: media is read-only, streamed with Range, never cached, and never logs its token`, () => {
    const body = find(MEDIA);
    assert.ok(text.includes(`${MEDIA} {\n`), 'the media location');
    const own = blocks(text).find((block) => block.head === 'limit_except GET');
    assert.ok(own && own.lines.includes('deny all;'), 'GET (and so HEAD) only');
    for (const line of [
      'access_log /var/log/nginx/access.log claw_media;',
      'error_log /var/log/nginx/error.log crit;',
      'proxy_buffering off;',
      'proxy_cache off;',
      'proxy_read_timeout 300;',
      'proxy_hide_header Cache-Control;',
      'add_header Cache-Control "no-store" always;',
      'add_header Referrer-Policy "no-referrer" always;',
      'add_header X-Frame-Options "DENY" always;',
    ]) {
      assert.ok(body.includes(line), line);
    }
    assert.match(body, /^proxy_set_header Range\s+\$http_range;$/mu);
    assert.match(body, /^proxy_set_header If-Range\s+\$http_if_range;$/mu);
    assert.match(body, /^proxy_set_header X-Real-IP\s+\$remote_addr;$/mu);
  });
}

test('the media log format writes a fixed path and keeps the fail2ban shape, the same in both edges', () => {
  const format = (text) => {
    const start = text.indexOf('log_format claw_media ');
    assert.ok(start > -1, 'log_format claw_media is declared');
    return text
      .slice(start, text.indexOf(';', start) + 1)
      .split('\n')
      .map((line) => line.trim())
      .join(' ');
  };
  const local = format(read('infra/nginx/nginx.conf'));
  assert.equal(format(read('infra/nginx/nginx.distributed.conf.template')), local);
  assert.ok(local.includes('"$request_method /api/v1/highlights/media/- $server_protocol"'));
  for (const variable of [
    '$request ',
    '$request"',
    '$uri',
    '$request_uri',
    '$args',
    '$query_string',
    '$http_referer',
  ]) {
    assert.ok(!local.includes(variable), `the media format must not log ${variable}`);
  }
  assert.match(local, /^log_format claw_media '\$remote_addr - \$remote_user \[\$time_local\] /u);
  assert.match(local, /crawler=\$claw_crawler_claimed verdict=\$claw_crawler_verdict';$/u);
});

// --- production .env -------------------------------------------------------------------------------------------------
test('the manifest gives both containers the worker token and the worker nothing else', () => {
  const rules = read('scripts/prod-required-env.manifest')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'));
  const of = (service) => rules.filter((line) => line.startsWith(`${service}|`));
  assert.ok(of('live-service').includes('live-service|ENCRYPTION_KEY|hex64|'));
  assert.ok(of('live-service').includes('live-service|HIGHLIGHT_WORKER_TOKEN|hex64|'));
  assert.deepEqual(of('highlight-worker'), [
    'highlight-worker|HIGHLIGHT_WORKER_TOKEN|hex64|',
    'highlight-worker|-|database|claw-pg-live',
  ]);
});

test('the server generates the worker token once, appends it and never prints it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claw-worker-token-'));
  try {
    const envFile = join(dir, '.env');
    writeFileSync(envFile, 'KEEP=1\n');
    const ensure = (...args) =>
      spawnSync(
        bashBinary,
        [
          'scripts/ensure-prod-env.sh',
          '--env',
          toBashPath(envFile),
          '--services',
          'highlight-worker',
          ...args,
        ],
        { cwd: repoPath(), encoding: 'utf8' },
      );
    assert.equal(ensure('--check').status, 1, 'missing: the deploy preflight stops here');
    const first = ensure();
    assert.equal(first.status, 0, `${first.stdout}${first.stderr}`);
    const written = /^HIGHLIGHT_WORKER_TOKEN=([0-9a-f]{64})$/mu.exec(readFileSync(envFile, 'utf8'));
    assert.ok(written, '64 hex characters');
    assert.ok(!`${first.stdout}${first.stderr}`.includes(written[1]), 'never printed');
    const again = ensure();
    assert.equal(again.status, 0);
    assert.equal(readFileSync(envFile, 'utf8').split('HIGHLIGHT_WORKER_TOKEN=').length, 2);
    assert.ok(readFileSync(envFile, 'utf8').startsWith('KEEP=1\n'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
