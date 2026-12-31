import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

const script = readFileSync(repoPath('scripts/deploy-prod.sh'), 'utf8').replaceAll('\r\n', '\n');
const deploymentRehearsal = readFileSync(
  repoPath('tools/__tests__/deploy-prod-e2e.sh'),
  'utf8',
).replaceAll('\r\n', '\n');
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';
// The rehearsal takes ~140s on a CI runner plus the stall scenarios (2026-10-14); past 7
// minutes it is hung, and the partial output is printed.
const REHEARSAL_TIMEOUT_MS = 420_000;
const gitignore = readFileSync(repoPath('.gitignore'), 'utf8');
const prodCompose = readFileSync(repoPath('docker/docker-compose.prod.services.yml'), 'utf8');
const prodDatabaseCompose = readFileSync(
  repoPath('docker/docker-compose.prod.databases.yml'),
  'utf8',
);
const devCompose = readFileSync(repoPath('docker/docker-compose.dev.services.yml'), 'utf8');
const bashInstaller = readFileSync(repoPath('scripts/install.sh'), 'utf8');
const powershellInstaller = readFileSync(repoPath('scripts/install.ps1'), 'utf8');
const envExample = readFileSync(repoPath('.env.example'), 'utf8');

test('deploy-prod.sh is syntactically valid bash', () => {
  const result = spawnSync(bashBinary, ['-n', 'scripts/deploy-prod.sh'], {
    encoding: 'utf8',
    cwd: repoPath(),
  });
  assert.equal(result.status, 0, result.stderr);
});

test('deploy-prod composes production databases with services for dependency validation', () => {
  assert.match(script, /DB_COMPOSE_REL="docker\/docker-compose\.prod\.databases\.yml"/u);
  assert.match(
    script,
    /-f "\$PROJECT_ROOT\/\$DB_COMPOSE_REL"\s+-f "\$PROJECT_ROOT\/\$SVC_COMPOSE_REL"/u,
  );
  assert.match(prodDatabaseCompose, /^ {2}pg-thread-generation:/mu);
  assert.match(prodCompose, /^ {6}pg-thread-generation:/mu);
});

test('deploy-prod.sh runs under a strict shell mode', () => {
  assert.match(script, /^set -Eeuo pipefail$/mu);
});

test('deploy-prod.sh never runs a destructive Docker or git operation', () => {
  // Read literally, not just "grep-absent": these strings must not appear
  // anywhere outside a comment that explicitly disclaims them (the file's own
  // "What this script will NEVER do" header quotes several of these on
  // purpose, so the assertion only looks at non-comment lines).
  const codeLines = script
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .join('\n');

  assert.doesNotMatch(codeLines, /docker compose[^\n]*\bdown\b/u);
  // `docker rm` is permitted in exactly one shape: removing a single replica
  // during a rolling deployment. Compose cannot replace one replica of a scaled
  // service outside swarm, so a zero-downtime rollout cannot be expressed
  // without it. The safety property is unchanged - the id comes from
  // `compose ps -q <service>`, so it is provably a replica of the service being
  // deployed and never a database, which lives in a different compose file.
  const dockerRemovals = codeLines
    .split(String.fromCharCode(10))
    .filter((line) => line.includes('docker rm'));
  assert.equal(dockerRemovals.length, 1);
  assert.ok(dockerRemovals[0].includes('-f "$id"'));
  assert.ok(script.includes('service_container_ids "$service"'));
  assert.doesNotMatch(codeLines, /\bdocker volume rm\b/u);
  assert.doesNotMatch(codeLines, /\bdocker system prune\b/u);
  // The disk clean-up (2026-12-14) removes dangling images and bounds the cache, nothing else.
  assert.doesNotMatch(codeLines, /\bdocker (?:volume|network|container) prune\b/u);
  assert.doesNotMatch(codeLines, /\bdocker (?:rmi|image rm)\b/u);
  assert.doesNotMatch(codeLines, /\bdocker image prune\b[^\n]*(?:\s-a\b|--all\b|--filter)/u);
  assert.doesNotMatch(codeLines, /--remove-orphans/u);
  assert.doesNotMatch(codeLines, /\bgit clean\b/u);
  assert.doesNotMatch(codeLines, /\bgit reset --hard\b/u);
  assert.doesNotMatch(codeLines, /\bmigrate reset\b/u);
});

test('deploy-prod.sh never pulls with a plain `git pull`', () => {
  assert.doesNotMatch(script, /(?<!#[^\n]*)\bgit pull\b/u);
});

test('deploy-prod.sh never echoes or cats the .env file', () => {
  assert.doesNotMatch(script, /\b(?:cat|echo)\s+"?\$ENV_FILE"?/u);
});

test('deploy-prod.sh recreates containers with --no-deps so unrelated healthy services are left alone', () => {
  assert.match(script, /compose up -d --no-deps --no-build/u);
});

test('deploy-prod.sh applies an explicit Docker Compose build concurrency limit', () => {
  assert.match(script, /BUILD_PARALLEL_LIMIT="\$\{COMPOSE_PARALLEL_LIMIT:-1\}"/u);
  assert.match(script, /docker compose --parallel "\$BUILD_PARALLEL_LIMIT"[^\n]* build/u);
  assert.match(script, /compose_build_bounded "\$remaining" "\$service"/u);
  // One build per image: services sharing an image are recreated from one build.
  assert.match(script, /for service in "\$\{PLAN_BUILD_SERVICES\[@\]\}"; do/u);
  assert.match(deploymentRehearsal, /--env-file \| --parallel \| -p \| -f\) shift 2/u);
  assert.match(script, /must be an integer from 1 to 4/u);
});

test('deploy-prod.sh bounds the whole image build so a wedged BuildKit step cannot hold the lock', () => {
  assert.match(script, /BUILD_TIMEOUT_SECONDS="\$\{CLAW_DEPLOY_BUILD_TIMEOUT:-10800\}"/u);
  assert.match(script, /timeout --foreground --kill-after=60 "\$timeout_seconds"/u);
  assert.match(script, /remaining=\$\(\(BUILD_TIMEOUT_SECONDS - elapsed\)\)/u);
  assert.match(script, /command -v timeout >\/dev\/null 2>&1 \|\| die/u);
  // 124 is `timeout` expiring, 137 the follow-up SIGKILL; neither may be retried.
  assert.match(script, /\[ "\$status" -eq 124 \] \|\| \[ "\$status" -eq 137 \]/u);
  assert.match(
    script,
    /exceeded the \$\{BUILD_TIMEOUT_SECONDS\}s deployment limit; refusing to retry/u,
  );
});

test('deploy-prod.sh aborts a stalled build early and retries it exactly once', () => {
  assert.match(script, /BUILD_STALL_SECONDS="\$\{CLAW_DEPLOY_BUILD_STALL_SECONDS:-600\}"/u);
  assert.match(script, /CLAW_DEPLOY_BUILD_STALL_SECONDS must be a whole number of seconds/u);
  assert.match(script, /CLAW_DEPLOY_BUILD_STALL_SECONDS must be at least 1 second/u);
  assert.match(script, /run_build_with_stall_watchdog\(\)/u);
  assert.match(script, /kill_process_tree "\$build_pid"/u);
  assert.match(script, /BuildKit stalled at: /u);
  assert.match(script, /retrying \$service once with a fresh session/u);
  assert.match(script, /DEPLOYMENT_FAILURE_CODE="BUILD_STALLED"/u);
  assert.match(script, /\[ "\$stall_retried" -eq 0 \]/u);
  // The cache is never dropped to recover a stall.
  assert.doesNotMatch(script, /builder prune[^\n]*stall/iu);
});

// 2026-12-21: swap was full, `next build` thrashed, printed nothing for 600 s twice and was called wedged.
test('the frontend alone gets the wider silent-build window', () => {
  assert.match(
    script,
    /FRONTEND_BUILD_STALL_SECONDS="\$\{CLAW_DEPLOY_FRONTEND_BUILD_STALL_SECONDS:-1800\}"/u,
  );
  assert.match(
    script,
    /\[ "\$service" != "frontend" \] \|\| BUILD_STALL_WINDOW="\$FRONTEND_BUILD_STALL_SECONDS"/u,
  );
  assert.match(script, /-ge "\$BUILD_STALL_WINDOW"/u);
});

test('the host memory report warns only when memory plus swap is short, and never fails', () => {
  const report = (lines) =>
    runBash(
      [
        'set -euo pipefail',
        'log() { printf "%s\\n" "$*"; }',
        'err() { printf "%s\\n" "$*"; }',
        bashFunction('report_host_memory'),
        'MEMINFO_FILE=$(mktemp)',
        `printf '%s\\n' ${lines.map((line) => `'${line}'`).join(' ')} >"$MEMINFO_FILE"`,
        'MIN_BUILD_MEMORY_MB=4096',
        'report_host_memory',
        'echo done',
        'rm -f "$MEMINFO_FILE"',
      ].join('\n'),
    );
  // The failed deployment's own figures.
  const full = report(['MemAvailable: 3185664 kB', 'SwapTotal: 8388604 kB', 'SwapFree: 3072 kB']);
  assert.match(full, /Host memory: 3111 MB available, 3 of 8191 MB swap free\./u);
  assert.match(full, /WARNING: less than 4096 MB/u);
  assert.match(full, /done/u);

  const healthy = report([
    'MemAvailable: 5242880 kB',
    'SwapTotal: 8388604 kB',
    'SwapFree: 4194304 kB',
  ]);
  assert.doesNotMatch(healthy, /WARNING/u);

  const unreadable = report(['MemTotal: 1 kB']);
  assert.equal(unreadable.trim(), 'done');
});

test('deploy-prod.sh never lets a child process inherit the deploy lock', () => {
  // bash passes open descriptors to children, so a build that outlives the
  // deployment would keep holding fd 200 — the two-day outage of 2026-08-20.
  // Every docker call that can outlive the deployment closes it: the compose
  // wrapper, the bounded build, the health inspection, the cache prune. The
  // `docker version` probes in preflight run before the lock is ever opened.
  assert.match(script, /docker compose "\$\{COMPOSE_ARGS\[@\]\}" "\$@" 200>&-/u);
  assert.match(
    script,
    /docker compose --parallel "\$BUILD_PARALLEL_LIMIT" "\$\{COMPOSE_ARGS\[@\]\}" build --pull "\$@" 200>&-/u,
  );
  assert.match(script, /docker inspect[\s\S]{0,240}?2>\/dev\/null 200>&-/u);
  assert.match(script, /docker builder prune[^\n]*200>&-/u);
  assert.match(script, /docker image prune -f 200>&-/u);
  assert.match(script, /docker info --format[^\n]*200>&-/u);
  // `docker logs` on a crash-looping container streams from a live container
  // and can outlive the deployment exactly like the others.
  assert.match(script, /docker logs[^\n]*200>&-/u);

  // And no new long-running docker call slips in without the same treatment.
  const dockerLines = script
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .filter((line) => /\bdocker (?:compose|inspect|builder|logs)\b/u.test(line))
    .filter((line) => !/\bversion\b/u.test(line))
    .filter((line) => !/^\s*(?:err|log|die) /u.test(line));
  // Two of the twelve are the rollback's: the image a container runs, and the
  // new containers' logs it reads for applied migrations. Two are the cache
  // bound's: the `--help` probe for the flag and the prune itself. Two are the stale-database
  // warning's: the compose definition hashes and the running container's label. One is the price floor's:
  // the image a running container was made from.
  assert.equal(dockerLines.length, 15, dockerLines.join('\n'));
  assert.match(script, /docker inspect --format '\{\{\.Image\}\}' "\$cid" 2>\/dev\/null 200>&-/u);
  assert.match(script, /docker logs "\$cid" 2>&1 200>&-/u);
  assert.match(script, /docker image inspect[^\n]*200>&-/u);
  for (const line of script.split('\n').filter((l) => /^[^#]*\bdocker tag "/u.test(l))) {
    assert.match(line, /200>&-/u, line);
  }
});

test('deploy-prod.sh aborts when the session that started it disappears', () => {
  assert.match(script, /ORPHAN_GUARD="\$\{CLAW_DEPLOY_ORPHAN_GUARD:-0\}"/u);
  assert.match(script, /start_orphan_guard\(\)/u);
  assert.match(script, /kill -0 "\$watched"/u);
  assert.match(script, /kill -TERM "-\$pgid"/u);
  assert.match(script, /session that started this deployment is gone/u);
  // The guard must be armed before the lock wait: waiting on a lock held by a
  // dead deployment is exactly the case it exists for.
  const body = script.split('main() {')[1] ?? '';
  const guardIndex = body.indexOf('start_orphan_guard');
  const lockIndex = body.indexOf('acquire_lock');
  assert.ok(guardIndex > -1 && lockIndex > -1);
  assert.ok(guardIndex < lockIndex, 'the orphan guard starts after the lock is taken');
});

test('deploy-prod.sh turns a terminating signal into a recorded failure', () => {
  assert.match(script, /trap 'on_terminating_signal TERM 15' TERM/u);
  assert.match(script, /trap 'on_terminating_signal INT 2' INT/u);
  assert.match(script, /trap 'on_terminating_signal HUP 1' HUP/u);
  assert.match(script, /Deployment aborted by SIG\$1/u);
});

test('deploy-prod.sh reports progress instead of blocking silently on the deploy lock', () => {
  assert.match(script, /LOCK_HEARTBEAT_SECONDS="\$\{CLAW_DEPLOY_LOCK_HEARTBEAT:-15\}"/u);
  assert.match(script, /while ! flock -w "\$slice" 200; do/u);
  assert.match(script, /Waiting for the deploy lock: \$\{waited\}s of \$\{LOCK_WAIT_SECONDS\}s/u);
  assert.match(script, /lock_holder_hint\(\)/u);
});

test('deploy-prod.sh retries only transient build-network failures with bounded backoff', () => {
  assert.match(script, /BUILD_RETRY_DELAYS=\(10 30\)/u);
  assert.match(script, /attempt=\$\(\(attempt \+ 1\)\)/u);
  assert.match(script, /\[ "\$attempt" -eq 3 \]/u);
  assert.match(script, /ECONNRESET\|ETIMEDOUT\|EAI_AGAIN/u);
  assert.match(script, /docker compose build failed for \$service with a non-transient error/u);
  assert.match(script, /transient network failure; retrying in/u);
});

test('deploy-prod.sh reloads nginx when the tracked maintenance asset changes', () => {
  assert.match(
    script,
    /infra\/nginx\/nginx\.conf \| infra\/nginx\/locations\.conf \| infra\/nginx\/public-tls\/maintenance\.html/u,
  );
});

test('deploy-prod.sh writes the deployed SHA only via the atomic record_deployment helper', () => {
  const writesToStateFile = [...script.matchAll(/>\s*"?\$STATE_FILE"?(?!\.tmp)/gu)];
  assert.deepEqual(writesToStateFile, [], 'a direct, non-atomic write to $STATE_FILE was found');
  assert.match(script, /printf '%s\\n' "\$sha" >"\$STATE_FILE\.tmp"/u);
  assert.match(script, /mv -f "\$STATE_FILE\.tmp" "\$STATE_FILE"/u);
});

test('deploy-prod.sh only calls record_deployment after health has been verified for every service', () => {
  const body = script.split('main() {')[1] ?? '';
  const healthIndex = body.indexOf('wait_for_service_health');
  const recordIndex = body.lastIndexOf('record_deployment');
  assert.ok(healthIndex > -1 && recordIndex > -1);
  assert.ok(
    healthIndex < recordIndex,
    'record_deployment appears before health verification in main()',
  );
});

test('deploy-prod.sh bounds the build cache before building and cleans Docker after the result is recorded', () => {
  const body = script.split('main() {')[1] ?? '';
  const healthIndex = body.lastIndexOf('wait_for_service_health');
  const recordIndex = body.lastIndexOf('record_deployment');
  const cleanupIndex = body.lastIndexOf('cleanup_docker_disk');

  assert.ok(healthIndex > -1 && cleanupIndex > -1 && recordIndex > -1);
  assert.ok(healthIndex < recordIndex && recordIndex < cleanupIndex);
  // After the rollout result is known and recorded: nothing can need the old images any more.
  assert.ok(
    body.indexOf('ROLLBACK_ARMED=0\n') < cleanupIndex,
    'the clean-up must run after the rollback is disarmed',
  );

  // Before the build as well, the cache only: a string of failed deploys filled the disk with
  // 236 GB of cache on 2026-09-25, because the only prune was post-health.
  const preBuild = body.indexOf('cleanup_build_cache');
  const build = body.indexOf('if ! build_services; then');
  assert.ok(preBuild > -1 && preBuild < build, 'the cache must be bounded before the build');
  assert.ok(body.indexOf('BUILD_ATTEMPTED=1') < build);
  assert.ok(
    body.indexOf('cleanup_dangling_images') === -1,
    'images are never removed before the build: the snapshot and the build still need them',
  );
  // Snapshot (the :claw-rollback tags) before anything is removed.
  assert.ok(body.indexOf('snapshot_rollback_images') < preBuild);
});

test('deploy-prod.sh cleans Docker from the EXIT trap after a failed or aborted build, after the rollback', () => {
  const trap = bashFunction('cleanup');
  assert.match(
    trap,
    /if \[ "\$BUILD_ATTEMPTED" = "1" \] && \[ "\$DOCKER_CLEANUP_DONE" != "1" \]; then\n\s+cleanup_docker_disk \|\| true/u,
  );
  // After the rollback has put the previous images back, before the lock is released so the
  // next deployment cannot race the prune.
  assert.ok(trap.indexOf('perform_rollback') < trap.indexOf('cleanup_docker_disk'));
  assert.ok(trap.indexOf('cleanup_docker_disk') < trap.indexOf('LOCK_DIR_HELD'));
  // Best-effort and bounded: never fails the deploy, never holds the lock forever.
  const prune = bashFunction('cleanup_build_cache');
  assert.match(prune, /timeout --kill-after=30 "\$BUILD_CACHE_PRUNE_TIMEOUT_SECONDS"/u);
  assert.match(prune, /return 0\n\}/u);
  const images = bashFunction('cleanup_dangling_images');
  assert.match(images, /timeout --kill-after=30 "\$IMAGE_PRUNE_TIMEOUT_SECONDS"/u);
  assert.match(images, /return 0\n\}/u);
  assert.match(bashFunction('cleanup_docker_disk'), /return 0\n\}/u);
});

test('deploy-prod.sh removes dangling images only, then bounds the cache at 10 GB with the flag the CLI has', () => {
  assert.match(script, /^BUILD_CACHE_BOUND="10GB"$/mu);
  assert.doesNotMatch(script, /20GB|--keep-storage 20/u);
  const prune = bashFunction('cleanup_build_cache');
  assert.match(prune, /docker builder prune --help/u);
  assert.match(prune, /\*--max-used-space\*\) bound_flag="--max-used-space"/u);
  assert.match(prune, /bound_flag="--keep-storage"/u);
  assert.match(prune, /docker builder prune --all --force "\$bound_flag" "\$BUILD_CACHE_BOUND"/u);
  // Images first (they pin cache records), then the cache, then the report.
  const all = bashFunction('cleanup_docker_disk');
  assert.ok(all.indexOf('cleanup_dangling_images') < all.indexOf('cleanup_build_cache'));
  assert.ok(all.indexOf('cleanup_build_cache') < all.indexOf('report_docker_disk_use'));
  // The image prune is the plain dangling one: no -a, no filter, no volumes, no networks.
  const images = bashFunction('cleanup_dangling_images');
  assert.match(images, /docker image prune -f 200>&-/u);
  const imageCommands = images
    .split('\n')
    .filter((line) => /\bdocker\b|\btimeout\b/u.test(line) && !/^\s*(?:#|log|err)\b/u.test(line))
    .join('\n');
  assert.doesNotMatch(imageCommands, /\s-a\b|--all|volume|network|container|--filter|rmi/u);
});

test('the rollback tag keeps the previous image out of the dangling set', () => {
  // The image a failed release goes back to is tagged <name>:claw-rollback before the build; a
  // tagged image is never dangling, and the clean-up runs only after the rollback has finished.
  assert.match(script, /docker tag "\$ROLLBACK_CHOICE" "\$keep"/u);
  assert.match(script, /ROLLBACK_TAG="claw-rollback"/u);
  const snapshot = bashFunction('snapshot_rollback_images');
  assert.match(snapshot, /choose_rollback_image/u);
  // Nothing in the clean-up names a tag, so no tag (:claw-rollback, :latest) can be removed by it.
  const cleanupCode = [
    'cleanup_docker_disk',
    'cleanup_dangling_images',
    'cleanup_build_cache',
    'report_docker_disk_use',
    'run_cleanup_step',
  ]
    .map(bashFunction)
    .join('\n')
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .join('\n');
  assert.doesNotMatch(
    cleanupCode,
    /claw-rollback|ROLLBACK_TAG|:latest|docker (?:rmi|image rm|tag)/u,
  );
});

/** Runs the real clean-up functions against a fake docker, timeout and df; returns what they did. */
function runCleanup({ script: extra = 'cleanup_docker_disk', docker = '', df = '', env = '' }) {
  const dir = mkdtempSync(join(tmpdir(), 'claw-docker-cleanup-'));
  const calls = join(dir, 'calls.log').replaceAll('\\', '/');
  try {
    const source = [
      ...[
        'run_cleanup_step',
        'cleanup_build_cache',
        'cleanup_dangling_images',
        'report_docker_disk_use',
        'cleanup_docker_disk',
      ].map(bashFunction),
      'log() { printf "%s\\n" "$*"; }',
      'err() { printf "%s\\n" "$*" >&2; }',
      'section() { printf "\\n%s\\n" "$*"; }',
      'DOCKER_CLEANUP_DONE=0 BUILD_CACHE_BOUND=10GB BUILD_CACHE_PRUNE_TIMEOUT_SECONDS=900',
      'IMAGE_PRUNE_TIMEOUT_SECONDS=900 DOCKER_DISK_WARN_PERCENT=20 CLEANUP_HEARTBEAT_SECONDS=30',
      `PROJECT_ROOT="${dir.replaceAll('\\', '/')}"`,
      `CALLS="${calls}"`,
      'timeout() { shift 2; "$@"; }',
      'df() { printf "df %s\\n" "$*" >>"$CALLS"; ' + (df || 'return 1') + '; }',
      `docker() { printf 'docker %s\\n' "$*" >>"$CALLS"; ${docker || 'return 0'}; }`,
      env,
      extra,
      'printf "RC=%s\\n" "$?"',
      'cat "$CALLS" >&2',
    ].join('\n');
    const result = spawnSync(bashBinary, ['-c', source], { encoding: 'utf8' });
    return {
      status: result.status,
      stdout: result.stdout.replaceAll('\r', ''),
      stderr: result.stderr.replaceAll('\r', ''),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const DF_GB_FREE = (percent, freeGb) =>
  `printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/sda1 405000000 1 ${freeGb * 1048576} ${percent}%% /\\n'`;
const DOCKER_WITH_NEW_FLAGS =
  'case "$1 $2 $3" in "builder prune --help") printf "      --max-used-space bytes\\n" ;; "info --format "*) printf "/var/lib/docker\\n" ;; esac';

test('cleanup_docker_disk removes dangling images, bounds the cache with --max-used-space, and reports the disk', () => {
  const run = runCleanup({ docker: DOCKER_WITH_NEW_FLAGS, df: DF_GB_FREE(14, 330) });
  assert.equal(run.status, 0, run.stderr);
  const calls = run.stderr.split('\n').filter((line) => /^(?:docker|df) /u.test(line));
  assert.deepEqual(calls, [
    'docker image prune -f',
    'docker builder prune --help',
    'docker builder prune --all --force --max-used-space 10GB',
    'docker info --format {{.DockerRootDir}}',
    'df -Pk /var/lib/docker',
  ]);
  assert.match(run.stdout, /Docker build cache is bounded to 10 GB \(--max-used-space\)/u);
  assert.match(
    run.stdout,
    /Docker disk after clean-up: 14% used, 330 GB free \(target 10-20% used\)\./u,
  );
  assert.doesNotMatch(run.stderr, /WARNING/u);
  assert.match(run.stdout, /RC=0/u);
});

test('cleanup_docker_disk keeps the old cache flag on a Docker CLI that has no --max-used-space', () => {
  const run = runCleanup({ docker: 'return 0', df: DF_GB_FREE(10, 350) });
  assert.match(run.stderr, /docker builder prune --all --force --keep-storage 10GB/u);
  assert.doesNotMatch(run.stderr, /--max-used-space 10GB/u);
  assert.match(run.stdout, /bounded to 10 GB \(--keep-storage\)/u);
});

test('cleanup_docker_disk warns, and never fails, when the disk is above 20% used', () => {
  const run = runCleanup({ docker: DOCKER_WITH_NEW_FLAGS, df: DF_GB_FREE(87, 50) });
  assert.match(run.stdout, /Docker disk after clean-up: 87% used, 50 GB free/u);
  assert.match(run.stderr, /WARNING: disk use is 87%, above the 20% target/u);
  assert.match(run.stdout, /RC=0/u);
  // Exactly at the target is not a warning.
  const at = runCleanup({ docker: DOCKER_WITH_NEW_FLAGS, df: DF_GB_FREE(20, 300) });
  assert.doesNotMatch(at.stderr, /WARNING/u);
});

test('cleanup_docker_disk measures the checkout filesystem when Docker root dir is unreadable', () => {
  const run = runCleanup({
    docker: DOCKER_WITH_NEW_FLAGS,
    df: 'case "$2" in /var/lib/docker) return 1 ;; *) ' + DF_GB_FREE(18, 280) + ' ;; esac',
  });
  assert.match(run.stdout, /Docker disk after clean-up: 18% used, 280 GB free/u);
  const none = runCleanup({ docker: DOCKER_WITH_NEW_FLAGS, df: 'return 1' });
  assert.match(none.stderr, /WARNING: could not read the disk use/u);
  assert.match(none.stdout, /RC=0/u);
});

test('every clean-up step is best effort: a failing prune still lets the next step and the report run', () => {
  const run = runCleanup({
    docker:
      'case "$1 $2" in "image prune") echo "daemon busy"; return 1 ;; "builder prune") [ "$3" = "--help" ] || return 1 ;; esac',
    df: DF_GB_FREE(30, 200),
  });
  assert.match(run.stderr, /WARNING: dangling Docker image cleanup failed/u);
  assert.match(run.stderr, /WARNING: Docker build cache cleanup failed/u);
  assert.match(run.stderr, /daemon busy/u);
  assert.match(run.stdout, /Docker disk after clean-up: 30% used/u);
  assert.match(run.stdout, /RC=0/u);
  assert.equal(run.status, 0);
});

test('a slow clean-up step keeps talking, so the SSH channel is not dropped', () => {
  const run = runCleanup({
    docker: 'case "$1 $2" in "image prune") sleep 2.3; echo "Total reclaimed space: 157GB" ;; esac',
    df: DF_GB_FREE(14, 330),
    env: 'CLEANUP_HEARTBEAT_SECONDS=1',
  });
  assert.match(run.stdout, /Dangling image removal is still running\.\.\./u);
  assert.match(run.stdout, /Total reclaimed space: 157GB/u);
});

const pythonBin = ['python3', 'python'].find(
  (candidate) =>
    spawnSync(candidate, ['-c', 'import json, sys'], { encoding: 'utf8' }).status === 0,
);

function versionOnly(before, after) {
  const dir = mkdtempSync(join(tmpdir(), 'claw-version-only-'));
  try {
    writeFileSync(join(dir, 'before.json'), JSON.stringify(before, null, 2));
    writeFileSync(join(dir, 'after.json'), JSON.stringify(after, null, 2));
    const result = spawnSync(
      bashBinary,
      [
        '-c',
        `${bashFunction('manifest_differs_only_in_versions')}\nmanifest_differs_only_in_versions "$1" "$2" "$3"`,
        'bash',
        pythonBin ?? 'python3',
        join(dir, 'before.json').replaceAll('\\', '/'),
        join(dir, 'after.json').replaceAll('\\', '/'),
      ],
      { encoding: 'utf8' },
    );
    return result.status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test(
  'a manifest that changed only its release versions is not a change (ADR-123)',
  { skip: pythonBin ? false : 'python is not installed on this machine' },
  () => {
    const root = (version, extra = {}) => ({ name: 'claw', version, private: true, ...extra });
    assert.equal(versionOnly(root('1.137.0'), root('1.138.0')), 0, 'root version bump');

    // The shape of 37c813f5e: shared-utilities pins its siblings exactly.
    const utilities = (version, lodash = '^4.17.21') => ({
      name: '@claw/shared-utilities',
      version,
      dependencies: {
        '@claw/shared-constants': version,
        '@claw/shared-types': version,
        lodash,
      },
    });
    assert.equal(versionOnly(utilities('1.137.0'), utilities('1.138.0')), 0, 'internal pins');
    assert.equal(
      versionOnly(utilities('1.137.0'), utilities('1.138.0', '^4.18.0')),
      1,
      'a third-party dependency moving alongside the bump is a real change',
    );

    const star = { name: 'svc', version: '1.0.0', dependencies: { '@claw/shared-types': '*' } };
    const pinned = {
      name: 'svc',
      version: '1.0.1',
      dependencies: { '@claw/shared-types': '1.0.1' },
    };
    assert.equal(versionOnly(star, pinned), 1, 'a `*` pin becoming exact is a real change');
    assert.equal(
      versionOnly(root('1.0.0'), root('1.0.1', { scripts: { build: 'x' } })),
      1,
      'a script change is a real change',
    );

    const lock = (version, leftPad = '1.0.0') => ({
      name: 'claw',
      version,
      lockfileVersion: 3,
      requires: true,
      packages: {
        '': { name: 'claw', version, workspaces: ['apps/*', 'packages/*'] },
        'apps/claw-auth-service': {
          name: 'claw-auth-service',
          version,
          dependencies: { '@claw/shared-types': version },
        },
        'node_modules/@claw/shared-types': { resolved: 'packages/shared-types', link: true },
        'node_modules/left-pad': {
          version: leftPad,
          resolved: `https://r/left-pad-${leftPad}.tgz`,
        },
      },
    });
    assert.equal(versionOnly(lock('1.137.0'), lock('1.138.0')), 0, 'lockfile workspace versions');
    assert.equal(
      versionOnly(lock('1.137.0'), lock('1.138.0', '1.0.1')),
      1,
      'a real dependency upgrade in the lockfile stays broad impact',
    );

    assert.equal(versionOnly(root('1.0.0'), 'not json'), 1, 'shape change is a change');
  },
);

test('drop_version_only_changes runs on the real diff, before planning, and spares baked manifests', () => {
  const body = script.split('main() {')[1] ?? '';
  const diff = body.indexOf('git diff --name-only --no-renames');
  const drop = body.indexOf('drop_version_only_changes "$old_sha" "$new_sha"');
  const plan = body.indexOf('compute_plan');
  assert.ok(diff > -1 && drop > diff && drop < plan);
  // The frontend inlines its package.json version as APP_VERSION.
  assert.match(script, /VERSION_BAKED_MANIFESTS=\(\n\s+'apps\/claw-frontend\/package\.json'\n\)/u);
  assert.match(bashFunction('drop_version_only_changes'), /! is_version_baked_manifest "\$file"/u);
  // Without python the filter must fail SAFE: every manifest stays a change.
  assert.match(
    bashFunction('drop_version_only_changes'),
    /python3 is unavailable; every changed manifest counts as a real change/u,
  );
});

test('deploy-prod.sh validates the target argument as a hex commit SHA before doing anything else', () => {
  assert.match(script, /\*\[!0-9a-fA-F\]\* \| ''\)/u);
});

test('deploy-prod.sh refuses to deploy over tracked working-tree modifications', () => {
  assert.match(
    script,
    /git -C "\$PROJECT_ROOT" status --porcelain --untracked-files=no --ignore-submodules=all/u,
  );
});

test('deploy-prod.sh guards against deploying an older commit without an explicit opt-in', () => {
  assert.match(script, /CLAW_DEPLOY_ALLOW_ROLLBACK/u);
  assert.match(script, /merge-base --is-ancestor "\$new_sha" "\$old_sha"/u);
});

test('deploy-prod.sh takes a deploy lock before touching the checkout', () => {
  assert.match(script, /acquire_lock/u);
  assert.match(script, /flock/u);
});

test('deployment host state is explicitly ignored by git', () => {
  assert.match(gitignore, /^\.deploy\/$/mu);
});

test('deploy-prod.sh writes a bounded status document atomically', () => {
  assert.match(script, /DEPLOYMENT_STATUS_FILE="\$STATE_DIR\/status\.json"/u);
  assert.match(script, /write_deployment_status\(\)/u);
  assert.match(script, />"\$DEPLOYMENT_STATUS_FILE\.tmp"/u);
  assert.match(script, /mv -f "\$DEPLOYMENT_STATUS_FILE\.tmp" "\$DEPLOYMENT_STATUS_FILE"/u);
  assert.match(script, /"schemaVersion":1/u);
  assert.doesNotMatch(script, /"(?:error|logs|output)":/u);
});

test('deploy-prod.sh records phases, verification heartbeats, and bounded failure state', () => {
  for (const phase of [
    'preparing',
    'planning',
    'building',
    'deploying',
    'reloading_nginx',
    'verifying',
    'finalizing',
  ]) {
    assert.match(script, new RegExp(`set_deployment_phase "${phase}"`, 'u'), phase);
  }
  assert.match(script, /DEPLOYMENT_PHASE="completed"/u);
  assert.match(script, /set_deployment_phase "verifying" "\$svc"/u);
  assert.match(script, /DEPLOYMENT_FAILURE_CODE="DEPLOYMENT_FAILED"/u);
  assert.match(script, /record_failed_deployment/u);
});

test('deploy-prod.sh accepts only a GitHub workflow URL as optional status metadata', () => {
  assert.match(script, /CLAW_DEPLOY_WORKFLOW_URL/u);
  assert.match(script, /https:\/\/github\.com\//u);
});

test('auth-service receives the host-owned deployment state directory', () => {
  // Writable, unlike auth-service's other binds: the admin deployment page
  // clears a stuck rollout and pauses the automatic lane by writing
  // status.json and automation.json. deployed-sha and history.log stay owned
  // by deploy-prod.sh, which simply overwrites status.json on its next phase.
  assert.match(prodCompose, /auth-service:[\s\S]*?- \.\.\/\.deploy:\/app\/\.deploy\r?\n/u);
  assert.match(devCompose, /auth-service:[\s\S]*?- \.\.\/\.deploy:\/app\/\.deploy\r?\n/u);
  assert.doesNotMatch(prodCompose, /\.deploy:\/app\/\.deploy:ro/u);
  assert.doesNotMatch(devCompose, /\.deploy:\/app\/\.deploy:ro/u);
  assert.match(bashInstaller, /mkdir -p "\$PROJECT_ROOT\/\.deploy"/u);
  assert.match(powershellInstaller, /New-Item[^\n]+\.deploy[^\n]+-Force/u);
  assert.match(envExample, /^DEPLOYMENT_STATUS_FILE=\/app\/\.deploy\/status\.json$/mu);
  assert.match(envExample, /^DEPLOYMENT_AUTOMATION_FILE=\/app\/\.deploy\/automation\.json$/mu);
});

test('the manual deployment credential set is documented as all-or-nothing', () => {
  for (const key of ['GITHUB_DEPLOY_TOKEN', 'GITHUB_DEPLOY_REPOSITORY', 'GITHUB_DEPLOY_REF']) {
    assert.match(envExample, new RegExp(`^${key}=`, 'mu'), key);
    assert.match(bashInstaller, new RegExp(`^${key}=`, 'mu'), key);
    assert.match(powershellInstaller, new RegExp(`^${key}=`, 'mu'), key);
  }
  assert.doesNotMatch(envExample, /^GITHUB_DEPLOY_TOKEN=.+$/mu);
});

test('deploy-prod.sh obeys the automatic-deploy switch only on the automatic lane', () => {
  assert.match(script, /AUTOMATION_FILE="\$STATE_DIR\/automation\.json"/u);
  assert.match(script, /automatic_deploy_paused\(\)/u);
  assert.match(script, /CLAW_DEPLOY_TRIGGER:-auto/u);
  assert.match(script, /\[ "\$trigger" = "auto" \] && automatic_deploy_paused/u);
  // The gate runs first of all: before the orphan guard, before the lock, and
  // before anything touches the checkout. A paused rollout does no work at all.
  assert.match(
    script,
    /assert_lane_allowed\n(?:\s*#[^\n]*\n)*\s+start_orphan_guard\n\s+preflight\n\s+acquire_lock/u,
  );
});

test('terminal deployment status triggers a best-effort internal notification', () => {
  assert.match(script, /notify_deployment_status\(\)/u);
  assert.match(script, /internal\/deployment\/notify/u);
  assert.match(script, /process\.env\.INTER_SERVICE_AUTH_TOKEN/u);
  assert.doesNotMatch(script, /Authorization: Service \$INTER_SERVICE_AUTH_TOKEN/u);
  assert.match(script, /record_failed_deployment\(\)[\s\S]*notify_deployment_status/u);
  assert.match(script, /record_completed_deployment_status\(\)[\s\S]*notify_deployment_status/u);
});

test('the end-to-end rehearsal detaches from an inherited git environment', () => {
  // git exports GIT_DIR (absolute, in a linked worktree) to its hooks, and it
  // outranks `git -C <dir>`. Without this unset, running the gates from a
  // pre-push hook inside a `git worktree` made the rehearsal commit its fake
  // history onto the developer's real branch and replace their index.
  const e2e = readFileSync(repoPath('tools/__tests__/deploy-prod-e2e.sh'), 'utf8');
  const beforeFirstGit = e2e.slice(0, e2e.search(/^\s*git /mu));

  for (const variable of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
    assert.match(beforeFirstGit, new RegExp(`\\b${variable}\\b`, 'u'), variable);
  }
  assert.match(beforeFirstGit, /^unset GIT_DIR /mu);
});

test(
  'end-to-end rehearsal: first deploy, selective deploy, shared-package fan-out, no-op, rollback guard, build/health failure, locking',
  {
    skip:
      process.platform === 'win32'
        ? 'Unix deployment rehearsal is unsafe with Windows Git and bash /tmp paths'
        : false,
  },
  () => {
    // node:test's own `timeout` cannot interrupt a test blocked in spawnSync, so
    // a hung rehearsal used to block the whole run. spawnSync's timeout kills
    // the child, and the status assertion below then fails loudly.
    const result = spawnSync(bashBinary, ['tools/__tests__/deploy-prod-e2e.sh'], {
      encoding: 'utf8',
      cwd: repoPath(),
      timeout: REHEARSAL_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    if (result.error || result.status !== 0) {
      // Partial output is the only clue to WHICH scenario hung or failed, so
      // print it before any assertion can throw.
      process.stderr.write(
        `--- rehearsal output (${result.error?.message ?? `exit ${result.status}`}) ---\n`,
      );
      process.stderr.write(String(result.stdout ?? ''));
      process.stderr.write(String(result.stderr ?? ''));
    }
    assert.equal(
      result.error?.code,
      undefined,
      `deploy-prod-e2e.sh did not finish within ${REHEARSAL_TIMEOUT_MS / 1000}s (${result.error?.message})`,
    );
    assert.equal(
      result.status,
      0,
      'deploy-prod-e2e.sh reported at least one failing assertion — see output above',
    );
    assert.doesNotMatch(result.stdout ?? '', /FAIL/u);
  },
);

test('rollback is armed before the first build and disarmed only once every service is healthy', () => {
  const body = script.split('main() {')[1] ?? '';
  const snapshot = body.indexOf('\n  snapshot_rollback_images\n');
  const arm = body.indexOf('\n  ROLLBACK_ARMED=1\n');
  const build = body.indexOf('if ! build_services; then');
  const unhealthy = body.indexOf('die "health verification failed"');
  const disarm = body.indexOf('\n  ROLLBACK_ARMED=0\n');
  assert.ok(snapshot > -1 && arm > -1 && build > -1 && unhealthy > -1 && disarm > -1);
  assert.ok(snapshot < arm && arm < build, 'the images are remembered before a build moves a tag');
  assert.ok(unhealthy < disarm, 'disarming before the health check would skip the rollback');
  assert.ok(disarm < body.lastIndexOf('record_deployment'));

  const cleanup = bashFunction('cleanup');
  assert.ok(
    cleanup.indexOf('perform_rollback') > -1 &&
      cleanup.indexOf('perform_rollback') < cleanup.indexOf('record_failed_deployment'),
    'every failure and abort passes through cleanup, and rolls back before it reports itself',
  );
});

test('rollback reports migrations and never reverses one', () => {
  assert.match(script, /DATABASE MIGRATIONS RAN during this deployment and were NOT reversed/u);
  const codeLines = script
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .join('\n');
  assert.doesNotMatch(codeLines, /\bmigrate (?:resolve|diff|down)\b|\bdb (?:push|execute)\b/u);
});

// A crash-looping container with a declared healthcheck reports health
// "starting" forever and never "unhealthy", so the health poll could not tell
// it apart from a slow boot and waited out the full CLAW_DEPLOY_HEALTH_TIMEOUT
// (420s) per service. The 2026-09-02 chat-service rollout therefore took 23
// minutes to report a failure that was certain within 30 seconds. RestartCount
// is the decisive signal: Docker increments it only when the main process
// exited and the restart policy brought it back.
test('deploy-prod.sh fails a rollout fast on a crash loop instead of waiting out the health timeout', () => {
  assert.match(
    script,
    /container_restart_count\(\)/u,
    'no container_restart_count helper — the health poll cannot see a crash loop',
  );
  assert.match(
    script,
    /--format '\{\{\.State\.RestartCount\}\}'/u,
    'crash-loop detection must read .State.RestartCount, the only decisive signal',
  );

  const body = script.slice(script.indexOf('wait_for_service_health()'));
  const restartCheck = body.indexOf('container_restart_count');
  const healthCheck = body.indexOf('container_state');
  assert.ok(restartCheck > -1, 'wait_for_service_health does not check the restart count');
  assert.ok(
    restartCheck < healthCheck,
    'the crash-loop check must run BEFORE the health state read, or a "starting" container still costs the full timeout',
  );
  assert.match(
    body.slice(restartCheck, restartCheck + 600),
    /docker logs --tail/u,
    'a crash-loop failure must print the container log, or the operator has to go find it by hand',
  );
});

test('the crash-loop restart threshold is tunable and tolerates a single transient restart', () => {
  const match = /CRASH_LOOP_RESTARTS="\$\{CLAW_DEPLOY_CRASH_LOOP_RESTARTS:-(\d+)\}"/u.exec(script);
  assert.ok(match, 'CRASH_LOOP_RESTARTS must be overridable via CLAW_DEPLOY_CRASH_LOOP_RESTARTS');
  const threshold = Number(match[1]);
  assert.ok(
    threshold >= 2,
    `threshold ${threshold} would fail a rollout on one transient boot-order restart`,
  );
  assert.ok(threshold <= 5, `threshold ${threshold} is high enough to waste most of the timeout`);
  assert.match(script, /^#\s+CLAW_DEPLOY_CRASH_LOOP_RESTARTS/mu, 'the new knob is undocumented');
});

// A rolling replace must judge the replica it just created, never the whole
// service. Mid-rollout the untouched replicas still run the OLD image, so a
// whole-service health wait lets a not-yet-replaced broken replica abort the
// rollout — which deadlocks the exact situation a deploy exists to resolve:
// production cannot be repaired by deploying the fix. On 2026-09-02 a
// chat-service rollout failed one second after creating a healthy new replica,
// because a surviving old one was unhealthy.
test('rolling_recreate_service waits on the NEW replica, not on the whole service', () => {
  const start = script.indexOf('rolling_recreate_service()');
  assert.ok(start > -1, 'rolling_recreate_service is gone');
  const body = script.slice(start, script.indexOf('\n}', start));

  assert.match(
    body,
    /wait_for_container_health "\$fresh"/u,
    'the rolling loop must wait on the newly created container id',
  );

  const loopEnd = body.indexOf('  done');
  assert.ok(loopEnd > -1, 'cannot find the end of the per-replica loop');
  const insideLoop = body.slice(0, loopEnd);
  assert.doesNotMatch(
    insideLoop,
    /wait_for_service_health/u,
    'a whole-service health wait INSIDE the loop lets an old replica veto the rollout',
  );

  // The whole-service assertion still has to happen — once, after every replica
  // is on the new image. Dropping it would let a rollout pass while a replica
  // it already replaced had since died.
  assert.match(
    body.slice(loopEnd),
    /wait_for_service_health "\$service"/u,
    'the rollout must still prove the whole service healthy after the loop',
  );
});

test('wait_for_container_health judges exactly one container and reports its log', () => {
  const start = script.indexOf('wait_for_container_health()');
  assert.ok(start > -1, 'wait_for_container_health is missing');
  const body = script.slice(start, script.indexOf('\nwait_for_service_health()', start));

  assert.doesNotMatch(
    body,
    /service_container_ids/u,
    'it must not enumerate the service — that is the whole-service check it exists to avoid',
  );
  for (const outcome of ['healthy', 'unhealthy', 'missing']) {
    assert.ok(body.includes(`${outcome})`), `no case branch for "${outcome}"`);
  }
  assert.match(body, /docker logs --tail/u, 'an unhealthy replica must report its log');
});

/**
 * Extracts one top-level bash function from deploy-prod.sh, verbatim, so the
 * tests below run the REAL code rather than a copy of its logic.
 */
function bashFunction(name) {
  const start = script.indexOf(`\n${name}() {`);
  assert.ok(start > -1, `${name} is missing from deploy-prod.sh`);
  const end = script.indexOf('\n}\n', start);
  return script.slice(start + 1, end + 2);
}

function runBash(source) {
  const result = spawnSync(bashBinary, ['-c', source], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.replaceAll('\r', '');
}

const PROFILED_FIXTURE = [
  'name: claw',
  'services:',
  '  api:',
  '    build:',
  '      dockerfile: apps/claw-api/Dockerfile',
  '  ollama-service:',
  "    profiles: ['local-ai']",
  '    build:',
  '      dockerfile: apps/claw-ollama-service/Dockerfile',
  '  crawl4ai:',
  "    profiles: ['crawl4ai']",
  '    image: unclecode/crawl4ai:0.9.4',
  '  both:',
  '    profiles: ["crawl4ai", "firecrawl"]',
  '    image: example/both',
  '  listed:',
  '    profiles:',
  '      - firecrawl',
  '    image: example/listed',
  'networks:',
  '  claw-network:',
  '    external: true',
  '',
].join('\n');

test('parse_compose_services records EVERY profile a service has, not only local-ai', () => {
  const out = runBash(
    `${bashFunction('parse_compose_services')}\nparse_compose_services /dev/stdin <<'YAML'\n${PROFILED_FIXTURE}YAML\n`,
  );
  assert.deepEqual(out.trim().split('\n'), [
    'api|apps/claw-api/Dockerfile|',
    'ollama-service|apps/claw-ollama-service/Dockerfile|local-ai',
    'crawl4ai||crawl4ai',
    'both||crawl4ai,firecrawl',
    'listed||firecrawl',
  ]);
});

test('service_profiles_active: an unprofiled service is always on; a profiled one only with a live profile', () => {
  const check = (activeProfiles, profiles) =>
    runBash(
      `${bashFunction('service_profiles_active')}\nACTIVE_PROFILES='${activeProfiles}'\nif service_profiles_active '${profiles}'; then echo on; else echo off; fi\n`,
    ).trim();

  assert.equal(check('', ''), 'on');
  assert.equal(check('', 'crawl4ai'), 'off', 'a sidecar with no active profile must stay off');
  assert.equal(check('', 'local-ai'), 'off');
  assert.equal(check('crawl4ai', 'crawl4ai'), 'on');
  assert.equal(check('crawl4ai', 'firecrawl'), 'off');
  assert.equal(
    check('local-ai,firecrawl', 'crawl4ai,firecrawl'),
    'on',
    'any one live profile is enough',
  );
  assert.equal(
    check('crawl4ai', 'crawl4ai-extra'),
    'off',
    'profile names match whole, not by prefix',
  );
});

test('resolve_active_profiles reads CLAW_SCRAPER_PROFILES from the prod .env the way claw.sh does', () => {
  const run = (envFile, override, localAi) =>
    runBash(
      [
        bashFunction('resolve_active_profiles'),
        `ENV_FILE=$(mktemp)`,
        `printf '%s' '${envFile}' >"$ENV_FILE"`,
        override === null
          ? 'unset CLAW_SCRAPER_PROFILES'
          : `export CLAW_SCRAPER_PROFILES='${override}'`,
        `LOCAL_AI='${localAi}'`,
        'resolve_active_profiles 2>/dev/null',
        'printf "%s" "$ACTIVE_PROFILES"',
        'rm -f "$ENV_FILE"',
      ].join('\n'),
    );

  assert.equal(run('JWT_SECRET=x\n', null, 'false'), '', 'nothing configured → no profile');
  assert.equal(run('CLAW_SCRAPER_PROFILES=\n', null, 'false'), '');
  assert.equal(
    run('CLAW_SCRAPER_PROFILES=crawl4ai, FlareSolverr\r\n', null, 'false'),
    'crawl4ai,flaresolverr',
  );
  assert.equal(run('CLAW_SCRAPER_PROFILES=crawl4ai\n', null, 'true'), 'local-ai,crawl4ai');
  assert.equal(
    run('CLAW_SCRAPER_PROFILES=crawl4ai\n', 'firecrawl', 'false'),
    'firecrawl',
    'env overrides .env',
  );
  assert.equal(
    run('CLAW_SCRAPER_PROFILES=bogus,local-ai,crawl4ai\n', null, 'false'),
    'crawl4ai',
    'unknown names — and local-ai, which only CLAW_LOCAL_AI controls — are ignored',
  );
});

test('compute_plan gates profiled services BEFORE the image-only branch', () => {
  // The sidecars are image-only. When the profile gate sat after the
  // `[ -z "$dockerfile" ]` branch, every image-only profiled service was
  // selected and deployed regardless of its profile (incident 2026-09-25).
  const body = bashFunction('compute_plan');
  const gate = body.indexOf('service_profiles_active "$profiles"');
  const imageOnly = body.indexOf('if [ -z "$dockerfile" ]; then');
  assert.ok(gate > -1, 'compute_plan no longer applies the profile gate');
  assert.ok(gate < imageOnly, 'the profile gate must run before the image-only branch');
  assert.doesNotMatch(script, /\/local-ai\/ \{/u, 'the parser must not special-case local-ai');
});

// --- Two services built from one Dockerfile directory (2026-11-29) ---------------------------------------------
// Highlight Studio runs one image as two containers: live-service (the API) and highlight-worker (the engine), both
// built from apps/claw-live-service/Dockerfile and both naming image claw-live-service. compute_plan mapped a
// Dockerfile directory to the FIRST service built from it and stopped there, so a change under
// apps/claw-live-service/ rebuilt and recreated live-service while the worker kept running the old code, silently.

const toBashPath = (path) => path.replaceAll('\\', '/');

const SHARED_IMAGE_FIXTURE = [
  'name: claw',
  'services:',
  '  auth-service:',
  '    build:',
  '      context: ..',
  '      dockerfile: apps/claw-auth-service/Dockerfile',
  '  live-service:',
  '    build:',
  '      context: ..',
  '      dockerfile: apps/claw-live-service/Dockerfile',
  '    image: claw-live-service',
  '  highlight-worker:',
  '    build:',
  '      context: ..',
  '      dockerfile: apps/claw-live-service/Dockerfile',
  "    image: 'claw-live-service' # the same image, run with LIVE_ROLE=highlight-worker",
  '  nginx:',
  '    image: nginx:alpine',
  'networks:',
  '  claw-network:',
  '    external: true',
  '',
].join('\n');

/**
 * Runs the REAL planner through its own entry point (`deploy-prod.sh --plan`, no git, no Docker) against a fixture
 * production checkout. Returns the exit status, the whole output and every `name:` section as a list of lines.
 */
function planFor(compose, changedFiles, { args = [], env = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'claw-plan-shared-'));
  try {
    mkdirSync(join(root, 'docker'), { recursive: true });
    mkdirSync(join(root, '.ai', 'manifests'), { recursive: true });
    writeFileSync(join(root, 'docker', 'docker-compose.prod.services.yml'), compose);
    writeFileSync(
      join(root, '.ai', 'manifests', 'workspace-dependency-graph.json'),
      '{"edges":[]}\n',
    );
    writeFileSync(join(root, 'changed.txt'), changedFiles.map((file) => `${file}\n`).join(''));
    const result = spawnSync(
      bashBinary,
      [
        'scripts/deploy-prod.sh',
        '--plan',
        '--changed-files',
        toBashPath(join(root, 'changed.txt')),
        ...args,
      ],
      {
        cwd: repoPath(),
        encoding: 'utf8',
        env: {
          ...process.env,
          CLAW_DEPLOY_ROOT: toBashPath(root),
          CLAW_LOCAL_AI: 'false',
          CLAW_SCRAPER_PROFILES: '',
          ...env,
        },
      },
    );
    const output = `${result.stdout}${result.stderr}`.replaceAll('\r', '');
    const sections = {};
    let current = null;
    for (const line of output.split('\n')) {
      const header = /^([a-z][a-z -]*):\s*$/u.exec(line);
      if (header) {
        current = header[1];
        sections[current] = [];
      } else if (current && line.startsWith('  ')) {
        sections[current].push(line.trim());
      } else {
        current = null;
      }
    }
    return { status: result.status, output, sections };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// 2026-12-11: firecrawl-api and its three stores share a private network (firecrawl-data). A store recreated onto a
// network its running API is not on cuts the API off, and the deployer brings services up in stages, so every member
// must land in the SAME `compose up`: the image-only one (built services go up earlier, in a different command).
test('a compose change recreates every Firecrawl container in the one image-only up', () => {
  const { services } = parse(prodCompose, { merge: true });
  const members = Object.keys(services).filter((name) =>
    [services[name].networks].flat().includes('firecrawl-data'),
  );
  assert.equal(members.length, 4, `firecrawl-data has ${members.join(', ')}`);

  const plan = planFor(prodCompose, ['docker/docker-compose.prod.services.yml'], {
    env: { CLAW_SCRAPER_PROFILES: 'firecrawl' },
  });
  assert.equal(plan.status, 0, plan.output);
  const lines = plan.output.split('\n');
  const from = lines.indexOf('image-only services (recreated, never built):') + 1;
  assert.ok(from > 0, plan.output);
  const to = lines.findIndex((line, index) => index >= from && !line.startsWith('  '));
  const imageOnly = lines.slice(from, to).map((line) => line.trim());
  for (const name of [...members, 'firecrawl-playwright']) {
    assert.ok(imageOnly.includes(name), `${name} is not recreated with the other Firecrawl ones`);
    assert.ok(!plan.sections.services.includes(name), `${name} would go up in an earlier stage`);
  }
  assert.match(
    script,
    /compose up -d --no-deps --no-build --force-recreate "\$\{OTHER_IMAGE_SERVICES\[@\]\}"/u,
    'one command, forced, for every image-only container',
  );
});

test('a change under a Dockerfile directory plans EVERY service built from it, not the first one', () => {
  const plan = planFor(SHARED_IMAGE_FIXTURE, ['apps/claw-live-service/src/main.ts']);
  assert.equal(plan.status, 0, plan.output);
  assert.deepEqual(
    plan.sections.services,
    ['live-service', 'highlight-worker'],
    'the worker built from the same directory must be planned too, or it keeps running the old code',
  );
});

test('an image two planned services share is built once, and both containers are recreated from it', () => {
  const plan = planFor(SHARED_IMAGE_FIXTURE, ['apps/claw-live-service/src/main.ts']);
  assert.equal(plan.status, 0, plan.output);
  assert.deepEqual(plan.sections.builds, ['live-service'], 'one build for the shared image');
  assert.deepEqual(plan.sections['shared images'], [
    'claw-live-service: live-service highlight-worker',
  ]);

  const first = planFor(SHARED_IMAGE_FIXTURE, [], { args: ['--first-deployment'] });
  assert.equal(first.status, 0, first.output);
  assert.deepEqual(first.sections.services, ['auth-service', 'live-service', 'highlight-worker']);
  assert.deepEqual(first.sections.builds, ['auth-service', 'live-service']);
});

test('a service that shares an image with a planned one is planned with it, whatever selected the first', () => {
  // The GPU overlays select llamacpp-service by NAME, not by directory: a service sharing its image must come along,
  // or a rebuilt image leaves the second container on the old one.
  const compose = [
    'name: claw',
    'services:',
    '  llamacpp-service:',
    '    build:',
    '      dockerfile: apps/claw-llamacpp-service/Dockerfile',
    '    image: claw-llamacpp-service',
    '  llamacpp-sidecar:',
    '    build:',
    '      dockerfile: apps/claw-llamacpp-service/Dockerfile',
    '    image: claw-llamacpp-service',
    '',
  ].join('\n');
  const plan = planFor(compose, ['docker/docker-compose.prod.gpu-nvidia.yml'], {
    env: { CLAW_LOCAL_AI: 'true' },
  });
  assert.equal(plan.status, 0, plan.output);
  assert.deepEqual(plan.sections.services, ['llamacpp-service', 'llamacpp-sidecar']);
  assert.deepEqual(plan.sections.builds, ['llamacpp-service']);
});

test('two services that name one image but build different Dockerfiles are refused, never guessed', () => {
  const compose = SHARED_IMAGE_FIXTURE.replace(
    "      dockerfile: apps/claw-live-service/Dockerfile\n    image: 'claw-live-service'",
    "      dockerfile: apps/claw-other-service/Dockerfile\n    image: 'claw-live-service'",
  );
  assert.notEqual(compose, SHARED_IMAGE_FIXTURE, 'the fixture edit must apply');
  const plan = planFor(compose, [
    'apps/claw-live-service/src/main.ts',
    'apps/claw-other-service/src/a.ts',
  ]);
  assert.notEqual(plan.status, 0, plan.output);
  assert.match(plan.output, /live-service and highlight-worker both name image claw-live-service/u);
  assert.match(plan.output, /refusing to guess/u);
});

test('build_services runs one build per image, never one per container', () => {
  const out = runBash(
    [
      bashFunction('build_services'),
      'err() { printf "%s\\n" "$*" >&2; }',
      'run_build_with_stall_watchdog() { printf "build %s\\n" "$2"; }',
      'TMP_DIR=$(mktemp -d)',
      'BUILD_TIMEOUT_SECONDS=600',
      'BUILD_STALL_STATUS=97',
      'PLAN_SERVICES=(auth-service live-service highlight-worker)',
      'PLAN_BUILD_SERVICES=(auth-service live-service)',
      'build_services',
      'rm -rf "$TMP_DIR"',
    ].join('\n'),
  );
  assert.deepEqual(out.trim().split('\n'), ['build auth-service', 'build live-service']);
});

// ─── file-service's clamav: the one databases-file container a release recreates (ADR-262) ───

// Every non-comment line that RUNS a compose subcommand through the wrapper (messages quoting one do not count).
const composeCalls = script
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => /^(?:if ! )?compose [a-z]/u.test(line));

/** The service operands of one `compose up` line: what is left after the verb, the flags and the shell tail. */
function upOperands(line) {
  return line
    .replace(/^(?:if ! )?compose up /u, '')
    .replace(/(?:\s*\|\||\s*;).*$/u, '')
    .split(/\s+/u)
    .filter((word) => word !== '' && word !== '-d' && !word.startsWith('--') && word !== '"$mode"');
}

/** The service names declared by a compose file (two-space keys under `services:`). */
function composeServiceNames(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const names = [];
  let inServices = false;
  for (const line of lines) {
    if (/^[^\s#]/u.test(line)) {
      inServices = /^services:\s*$/u.test(line);
      continue;
    }
    const match = inServices ? /^ {2}([A-Za-z0-9_.-]+):\s*$/u.exec(line) : null;
    if (match) {
      names.push(match[1]);
    }
  }
  return names;
}

test('every compose up names its services from a closed list, so no path can reach a database', () => {
  const ups = composeCalls.filter((line) => /^(?:if ! )?compose up /u.test(line));
  assert.ok(ups.length >= 7, `found the up calls (${ups.length})`);
  const allowed = new Set([
    '"$CLAMAV_SERVICE"',
    '"$HIGHLIGHT_SCANNER_SERVICE"',
    // A literal application service of the services file (convert-worker-compose.test.mjs pins it).
    '"$CONVERT_WORKER_SERVICE"',
    '"$FILE_SERVICE"',
    '"${BULK_SERVICES[@]}"',
    '"${OTHER_IMAGE_SERVICES[@]}"',
    '"$service"',
    'nginx',
  ]);
  for (const line of ups) {
    assert.match(line, / --no-deps /u, `${line}: no dependency is ever started`);
    const operands = upOperands(line);
    assert.ok(operands.length > 0, `${line}: a bare up would start every database`);
    for (const operand of operands) {
      assert.ok(allowed.has(operand), `${line}: ${operand} is not an allowed up operand`);
    }
  }
  // No other compose verb that creates or changes a container exists in the deployer.
  for (const line of composeCalls) {
    assert.match(line, /^(?:if ! )?compose (?:up|ps|logs) /u, line);
  }
});

test('the only databases-file service the deployer can name is the literal clamav', () => {
  assert.equal(script.match(/^\s*CLAMAV_SERVICE=.*$/gmu)?.join('|'), 'CLAMAV_SERVICE="clamav"');
  const databases = composeServiceNames(prodDatabaseCompose);
  assert.ok(databases.includes('clamav'));
  assert.ok(databases.length > 18, 'the database services are listed');
  const applications = composeServiceNames(prodCompose);
  assert.ok(applications.includes('file-service'));
  // PLAN_* (the operands behind BULK_SERVICES, OTHER_IMAGE_SERVICES and "$service") is read from the SERVICES file,
  // which declares no database; nginx is not one either.
  assert.deepEqual(
    applications.filter((name) => databases.includes(name)),
    [],
  );
  assert.match(script, /git show "\$new_sha:\$SVC_COMPOSE_REL" >"\$COMPOSE_SNAPSHOT"/u);
  assert.match(script, /parse_compose_services "\$COMPOSE_SNAPSHOT" >"\$CATALOGUE_FILE"/u);
  assert.equal(databases.includes('nginx'), false);
  // And no database name is written as an operand anywhere in a compose call.
  for (const name of databases) {
    for (const line of composeCalls) {
      assert.equal(line.split(/\s+/u).includes(name), false, `${line} names ${name}`);
    }
  }
});

test('clamav is recreated alone, waited for, and before anything else is recreated', () => {
  const body = bashFunction('ensure_clamav_current');
  assert.match(body, /\[ "\$PLAN_CLAMAV" = "1" \] \|\| return 0/u);
  assert.match(body, /compose up -d --no-deps --no-build --force-recreate "\$CLAMAV_SERVICE"/u);
  assert.match(
    body,
    /wait_for_service_health "\$CLAMAV_SERVICE"/u,
    "the deployer's own bounded wait",
  );
  assert.doesNotMatch(body, /\b(?:while|until)\b/u, 'no polling loop of its own');
  assert.equal(body.match(/Nothing else was recreated/gu)?.length, 2, 'both failures say so');
  // An unfinished recreate is remembered: set before the up, cleared only after the health wait.
  const set = body.indexOf(': >"$CLAMAV_PENDING_FILE"');
  const clear = body.indexOf('rm -f "$CLAMAV_PENDING_FILE"');
  assert.ok(set > 0 && set < body.indexOf('compose up '), 'remembered before the up');
  assert.ok(clear > body.indexOf('wait_for_service_health'), 'forgotten only once healthy');

  const calls = [...script.matchAll(/^ +ensure_clamav_current$/gmu)].map((match) => match.index);
  assert.equal(calls.length, 2, 'the release with no affected service, and the normal rollout');
  const [early, rollout] = calls;
  assert.ok(early < script.indexOf('record_deployment "$new_sha" "$recorded"'));
  assert.ok(
    rollout > script.indexOf('if ! build_services; then'),
    'a failed build touches nothing',
  );
  assert.ok(rollout < script.indexOf('\n  ensure_highlight_scanner\n'));
  assert.ok(rollout < script.indexOf('\n  ensure_file_service_first\n'), 'before file-service');
});

test('the clamav definition compared between two commits is its own block and the anchors, not other services', () => {
  const dir = mkdtempSync(join(tmpdir(), 'claw-clamav-block-'));
  const original = prodDatabaseCompose.replaceAll('\r\n', '\n');
  const definition = (name, text) => {
    writeFileSync(join(dir, name), text);
    return runBash(
      [
        bashFunction('compose_service_definition'),
        `compose_service_definition '${join(dir, name).replaceAll('\\', '/')}' clamav`,
      ].join('\n'),
    );
  };
  const edit = (from, to) => {
    assert.ok(original.includes(from), from);
    return original.replace(from, to);
  };
  try {
    const base = definition('base.yml', original);
    assert.match(base, /^ {2}clamav:$/mu);
    assert.match(base, /^ {4}image: clamav\/clamav-debian:/mu);
    assert.match(base, /^x-claw-logging:/mu);
    assert.doesNotMatch(base, /redis|postgres|rabbitmq|^volumes:|^networks:/mu);
    // Same container: another service, a comment or a blank line moved.
    for (const [name, text] of [
      ['redis.yml', edit('image: rabbitmq:3-management-alpine', 'image: rabbitmq:4-alpine')],
      ['comment.yml', edit('\n  clamav:\n', '\n  clamav:\n    # a note\n\n')],
      ['volume.yml', edit('\n  clamav-data:\n', '\n  clamav-data:\n  another-volume:\n')],
    ]) {
      assert.equal(definition(name, text), base, name);
    }
    // A different container: its image, its command, its limits or the anchor it aliases moved.
    for (const [name, text] of [
      ['image.yml', edit('clamav-debian:1.5.5@', 'clamav-debian:1.5.6@')],
      ['command.yml', edit('/init &', '/init --verbose &')],
      ['oom.yml', edit('oom_score_adj: -900', 'oom_score_adj: -500')],
      ['anchor.yml', edit("max-file: '5'", "max-file: '9'")],
    ]) {
      assert.notEqual(definition(name, text), base, name);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the plan marks clamav for its config directory only, and never first-deploys it', () => {
  const planned = (files) => {
    const dir = mkdtempSync(join(tmpdir(), 'claw-clamav-plan-'));
    const list = join(dir, 'changed');
    writeFileSync(list, `${files.join('\n')}\n`);
    const result = spawnSync(
      bashBinary,
      ['scripts/deploy-prod.sh', '--plan', '--changed-files', list.replaceAll('\\', '/')],
      { encoding: 'utf8', cwd: repoPath() },
    );
    rmSync(dir, { recursive: true, force: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.replaceAll('\r', '');
  };
  assert.match(planned(['infra/clamav-fileservice/clamd.conf']), /^scanner-recreate: clamav$/mu);
  assert.doesNotMatch(planned(['infra/clamav/clamd.conf']), /scanner-recreate/u);
  assert.doesNotMatch(planned(['infra/clamav-fileservice/AGENTS.md']), /scanner-recreate/u);
});

test('a stuck scanner is named with its marker and override, and the override reaches only scanner steps', () => {
  assert.match(script, /^SKIP_SCANNER="\$\{CLAW_DEPLOY_SKIP_SCANNER:-0\}"$/mu);
  const clamav = bashFunction('ensure_clamav_current');
  assert.match(clamav, /\$CLAMAV_PENDING_FILE blocks every later deployment/u);
  assert.match(clamav, /CLAW_DEPLOY_SKIP_SCANNER=1/u);
  assert.equal(clamav.match(/ \$blocked"/gu)?.length, 2, 'both failure messages carry it');
  assert.match(bashFunction('ensure_highlight_scanner'), /\$HIGHLIGHT_PENDING_FILE/u);
  for (const name of ['ensure_file_service_first', 'wait_for_service_health']) {
    assert.doesNotMatch(bashFunction(name), /SKIP_SCANNER|scanner_skipped/u, name);
  }
});

// ─── release backups (owner order 2026-12-14) ───

test('the pre-release backup is taken once for every release', () => {
  const before = ({
    services = 'auth-service',
    images = '',
    scanner = 0,
    oldSha = 'abc',
    newSha = 'def',
    exit = 0,
    skip = '0',
    conf = '.',
  }) =>
    runBash(
      [
        bashFunction('release_changes_production'),
        bashFunction('release_backup_wanted'),
        bashFunction('backup_before_release'),
        'log() { echo "$*"; }; err() { echo "$*"; }; section() { echo "$*"; }',
        'die() { echo "DIED: $*"; exit 0; }',
        'release_version_of() { echo 1.2.3; }',
        `run_release_backup() { echo "BACKUP $1 $2"; return ${exit}; }`,
        `PLAN_SERVICES=(${services})`,
        `PLAN_IMAGE_SERVICES=(${images})`,
        `PLAN_CLAMAV=${scanner}`,
        `DEPLOYMENT_PREVIOUS_SHA='${oldSha}'`,
        `DEPLOYMENT_TARGET_SHA='${newSha}'`,
        `SKIP_BACKUP=${skip}`,
        `BACKUP_CONF_DIR='${conf}'`,
        `backup_before_release '${oldSha}'`,
        'echo RECREATE',
      ].join('\n'),
    );
  const taken = (out) => out.match(/^BACKUP .*$/gmu) ?? [];

  // Whether the release carries a migration is not asked, so both get exactly one.
  const release = before({});
  assert.deepEqual(taken(release), ['BACKUP pre-release 1.2.3']);
  assert.match(release, /RECREATE/u);
  assert.deepEqual(taken(before({ oldSha: '' })), ['BACKUP pre-release 0.0.0'], 'first deployment');

  // 1 = a failed tool, a disk below its floor included; 75 = lock not obtained; 124 = timed out.
  for (const exit of [1, 75, 124]) {
    const failed = before({ exit });
    assert.match(failed, new RegExp(`DIED: the pre-release backup failed \\(exit ${exit}\\)`, 'u'));
    assert.doesNotMatch(failed, /RECREATE/u);
  }

  assert.deepEqual(taken(before({ skip: '1' })), []);
  assert.deepEqual(taken(before({ conf: './no-such-directory' })), []);
  // A release that rebuilds nothing (docs, nginx, the scanner, image-only containers) is a release too.
  assert.deepEqual(taken(before({ services: '' })), ['BACKUP pre-release 1.2.3']);
  // Deploying the commit that is already live is not one, unless a container is still owed a recreate.
  const rerun = { services: '', oldSha: 'abc', newSha: 'abc' };
  assert.deepEqual(taken(before(rerun)), []);
  assert.equal(taken(before({ ...rerun, images: 'grafana' })).length, 1);
  assert.equal(taken(before({ ...rerun, scanner: 1 })).length, 1);
});

test('a release without its backups is flagged on the workflow run, and a late failure changes nothing', () => {
  const after = ({ exit = 0, skip = '0' }) =>
    runBash(
      [
        'set -e',
        bashFunction('release_changes_production'),
        bashFunction('release_backup_wanted'),
        bashFunction('backup_after_release'),
        'log() { echo "$*"; }; err() { echo "$*"; }; section() { echo "$*"; }',
        `run_release_backup() { return ${exit}; }`,
        'PLAN_SERVICES=(auth-service); PLAN_IMAGE_SERVICES=(); PLAN_CLAMAV=0',
        'DEPLOYMENT_PREVIOUS_SHA=abc; DEPLOYMENT_TARGET_SHA=def; DEPLOYMENT_VERSION=1.2.4',
        `SKIP_BACKUP=${skip}; BACKUP_CONF_DIR=.`,
        'backup_after_release',
        'echo "STATUS $?"',
      ].join('\n'),
    );
  // A line that starts with ::warning becomes an annotation on the GitHub run.
  assert.match(after({ exit: 124 }), /^::warning title=Post-release backup failed::.*124/mu);
  assert.match(after({ exit: 124 }), /^STATUS 0$/mu);
  assert.match(after({ skip: '1' }), /^::warning title=No release backup::/mu);
  assert.doesNotMatch(after({}), /::warning/u);
});

test('the deployer calls the backup tool only with arguments the tool accepts', () => {
  const tool = readFileSync(repoPath('scripts/backup/claw-backup.sh'), 'utf8');
  const call = bashFunction('run_release_backup');
  const flags = [...call.matchAll(/(?<=\s|\()--(kind|timeout|release|lock-wait)\b/gu)].map(
    (match) => match[1],
  );
  assert.deepEqual([...new Set(flags)].sort(), ['kind', 'lock-wait', 'release', 'timeout']);
  for (const flag of flags) {
    assert.match(tool, new RegExp(`^\\s*--${flag}\\)`, 'mu'), `claw-backup.sh takes --${flag}`);
  }
  assert.match(tool, /^case "\$KIND" in daily \| pre-release \| post-release\)/mu);
});

test('a wedged dockerd cannot hang the disk line', () => {
  assert.match(
    bashFunction('report_docker_disk_use'),
    /timeout --kill-after=\d+ "\$DOCKER_INFO_TIMEOUT_SECONDS" docker info /u,
  );
});

test('an abort kills a prune running under timeout and removes its output file', () => {
  const out = runBash(
    [
      bashFunction('kill_process_tree'),
      bashFunction('kill_running_children'),
      'CLEANUP_OUT=$(mktemp)',
      'file=$CLEANUP_OUT',
      'BACKUP_PID=""',
      'timeout 60 sleep 57 >/dev/null 2>&1 &',
      'CLEANUP_PID=$!',
      'pid=$CLEANUP_PID',
      'sleep 1',
      'kill_running_children',
      'wait "$pid" 2>/dev/null',
      'kill -0 "$pid" 2>/dev/null && echo alive || echo gone',
      '[ -e "$file" ] && echo file-left || echo file-removed',
    ].join('\n'),
  );
  assert.deepEqual(out.trim().split('\n'), ['gone', 'file-removed']);
  assert.match(bashFunction('on_terminating_signal'), /kill_running_children/u);
  assert.match(bashFunction('cleanup'), /kill_running_children/u);
});
