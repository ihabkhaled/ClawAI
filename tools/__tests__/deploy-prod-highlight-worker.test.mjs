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
  assert.deepEqual(worker.depends_on, live.depends_on);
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
    worker.environment.ENCRYPTION_KEY,
    '',
    'the media-parsing container never holds the key',
  );
  assert.equal(
    worker.environment.JWT_SECRET,
    '',
    'nor the token-signing secret: a decoder exploit must not be able to mint an access token',
  );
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
  assert.equal(worker.environment.SEED_ON_START, undefined);
});

test('the work volume is the worker only, the clips volume is shared, and both are declared', () => {
  const live = PROD.services['live-service'];
  const worker = PROD.services['highlight-worker'];
  assert.ok(worker.volumes.includes(WORK_MOUNT));
  assert.ok(worker.volumes.includes(CLIPS_MOUNT));
  assert.ok(live.volumes.includes(CLIPS_MOUNT), 'live-service serves the clips the worker writes');
  assert.ok(!live.volumes.includes(WORK_MOUNT), 'sources and frames stay in the worker');
  for (const compose of [PROD, DEV]) {
    assert.ok('highlight-work-data' in compose.volumes);
    assert.ok('highlight-clips-data' in compose.volumes);
  }
});

test('development keeps ONE live container that runs everything, with both volumes', () => {
  const live = DEV.services['live-service'];
  assert.equal(live.environment.LIVE_ROLE, 'all');
  assert.ok(live.volumes.includes(WORK_MOUNT));
  assert.ok(live.volumes.includes(CLIPS_MOUNT));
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

test('the deployer plans both containers from the REAL production compose and builds the image once', () => {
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
    writeFileSync(join(root, 'changed.txt'), 'apps/claw-live-service/src/main.ts\n');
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
    assert.match(output, /services:\n {2}live-service\n {2}highlight-worker\n/u);
    assert.match(output, /builds:\n {2}live-service\nshared images:\n/u);
    assert.match(output, / {2}claw-live-service: live-service highlight-worker\n/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
    'npx prisma migrate deploy',
    'node prisma/seeders/live-policy.seeder.cjs',
    'npm run dev',
  ]);
  const worker = runEntrypoint(entry, 'highlight-worker');
  assert.equal(worker.status, 0, worker.output);
  assert.deepEqual(worker.commands, ['npm run prisma:generate', 'npm run dev']);
  for (const role of ['api', '']) {
    const run = runEntrypoint(entry, role);
    assert.equal(run.status, 0, run.output);
    assert.ok(run.commands.includes('npx prisma migrate deploy'), `LIVE_ROLE='${role}' migrates`);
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
    assert.match(stage, /for filter in ass scdet ebur128 silencedetect; do/u);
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
test('the manifest gives the worker its database and live-service its key, never the worker', () => {
  const rules = read('scripts/prod-required-env.manifest')
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#'));
  const of = (service) => rules.filter((line) => line.startsWith(`${service}|`));
  assert.ok(of('live-service').includes('live-service|ENCRYPTION_KEY|hex64|'));
  assert.deepEqual(of('highlight-worker'), [
    'highlight-worker|PG_LIVE_PASSWORD|password|',
    'highlight-worker|LIVE_DATABASE_URL|derived|postgresql://claw:{PG_LIVE_PASSWORD}@pg-live:5432/claw_live?schema=public',
    'highlight-worker|-|database|claw-pg-live',
  ]);
});
