import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// The configuration of the Highlight Studio upload scanner (ADR-259): the files in infra/clamav that the
// `highlight-clamav` container reads, and the numbers in live-service that must match them. A clamd option that is
// wrong does not warn: a limit that is too small makes clamd answer "OK" for a file it did not scan (measured on the
// pinned image), a CR in a line stops it from starting. Runbook: docs/11-runbooks/runbook-highlight-worker.md,
// "Upload scanner". The proof with the real image is the opt-in spec highlight-clamd-real.spec.ts.

const raw = (relative) => readFileSync(repoPath(relative), 'utf8');
const CLAMD = raw('infra/clamav/clamd.conf');
const FRESHCLAM = raw('infra/clamav/freshclam.conf');
const ENTRYPOINT = raw('infra/clamav/entrypoint.sh');
const HIGHLIGHT = 'apps/claw-live-service/src/modules/highlights';

/** The value of one directive (the last one wins in clamd); undefined when it is not set. */
function directive(text, name) {
  const lines = text.split('\n').filter((line) => line.startsWith(`${name} `));
  return lines.at(-1)?.slice(name.length).trim();
}

test('no file of infra/clamav has a carriage return (a CR in a clamd option stops it from starting)', () => {
  for (const [name, text] of [
    ['clamd.conf', CLAMD],
    ['freshclam.conf', FRESHCLAM],
    ['entrypoint.sh', ENTRYPOINT],
  ]) {
    assert.equal(text.includes('\r'), false, `${name} must be LF`);
  }
  assert.match(
    raw('.gitattributes'),
    /^infra\/clamav\/\* text eol=lf$/mu,
    'git keeps them LF on every OS',
  );
});

test('clamd listens on TCP 3310 only, logs to the container, and scans on the disk volume', () => {
  assert.equal(directive(CLAMD, 'TCPSocket'), '3310');
  assert.equal(directive(CLAMD, 'TCPAddr'), '0.0.0.0');
  assert.equal(
    directive(CLAMD, 'LocalSocket'),
    undefined,
    'no unix socket: nothing else to reach it',
  );
  assert.equal(directive(CLAMD, 'Foreground'), 'yes');
  assert.equal(
    directive(CLAMD, 'LogFile'),
    undefined,
    'the root is read-only; clamd logs to the container',
  );
  assert.equal(
    directive(CLAMD, 'User'),
    undefined,
    'it already runs as the clamav user; "User" needs root',
  );
  assert.equal(directive(CLAMD, 'TemporaryDirectory'), '/var/lib/clamav/scratch');
});

test('every limit is the largest scannable file and a file over any limit is a refusal, never an "OK"', () => {
  assert.equal(
    directive(CLAMD, 'AlertExceedsMax'),
    'yes',
    'without it a file over a limit is "stream: OK", unscanned',
  );
  const limit = '2147483647';
  for (const name of ['StreamMaxLength', 'MaxFileSize', 'MaxScanSize']) {
    assert.equal(directive(CLAMD, name), limit, name);
  }
  // libclamav keeps 2 back: a stream of 2147483645 bytes is scanned, one more is refused (measured). The
  // constant that caps an upload must be exactly that.
  const constants = raw(`${HIGHLIGHT}/contracts/constants/highlight-policy.constants.ts`);
  const cap = /HIGHLIGHT_CLAMD_MAX_STREAM_BYTES = ([\d_]+);/u
    .exec(constants)?.[1]
    ?.replaceAll('_', '');
  assert.equal(Number(cap), Number(limit) - 2);
});

test('the scan windows of a big upload stay under the stream limit and overlap (ADR-272)', () => {
  const constants = raw(`${HIGHLIGHT}/contracts/constants/highlight-scan-window.constants.ts`);
  const mib = (name) => {
    const found = new RegExp(`${name} = (\\d+)n \\* 1024n \\* 1024n;`, 'u').exec(constants);
    assert.ok(found, `${name} is read`);
    return Number(found[1]) * 1024 * 1024;
  };
  const window = mib('HIGHLIGHT_SCAN_WINDOW_BYTES');
  const overlap = mib('HIGHLIGHT_SCAN_WINDOW_OVERLAP_BYTES');
  const limit = Number(directive(CLAMD, 'StreamMaxLength')) - 2;
  assert.ok(window < limit, 'a window is below what clamd takes in one stream');
  assert.ok(overlap >= 64 * 1024 * 1024, 'neighbouring windows share at least 64 MiB');
  assert.ok(overlap < window, 'the windows advance');
  assert.match(constants, /HIGHLIGHT_UPLOAD_HARD_MAX_BYTES = 20 \* 1024 \*\* 3;/u);
});

test('clamd takes few connections and drops a stalled one', () => {
  assert.ok(Number(directive(CLAMD, 'MaxThreads')) <= 4);
  assert.ok(Number(directive(CLAMD, 'MaxConnectionQueueLength')) <= 16);
  for (const name of ['ReadTimeout', 'CommandReadTimeout', 'SendBufTimeout', 'IdleTimeout']) {
    assert.ok(Number(directive(CLAMD, name)) > 0, `${name} is set`);
  }
});

test('clamd never ends a scan before the worker stops waiting, and every budget covers that wait', () => {
  const check = raw(`${HIGHLIGHT}/upload-check/constants/highlight-upload-check.constants.ts`);
  const windows = raw(`${HIGHLIGHT}/contracts/constants/highlight-scan-window.constants.ts`);
  const upload = raw(`${HIGHLIGHT}/upload/constants/highlight-upload.constants.ts`);
  const product = (text, name) => {
    const found = new RegExp(`${name} = ([0-9_ *]+);`, 'u').exec(text);
    assert.ok(found, `${name} is read`);
    return found[1]
      .split('*')
      .map((part) => Number(part.replaceAll('_', '').trim()))
      .reduce((total, factor) => total * factor, 1);
  };
  const base = product(check, 'HIGHLIGHT_CLAMD_VERDICT_BASE_WAIT_MS');
  const rate = product(check, 'HIGHLIGHT_CLAMD_VERDICT_MIN_BYTES_PER_SECOND');
  const waitMs = (bytes) => base + (bytes * 1000) / rate;
  const largest = waitMs(Number(directive(CLAMD, 'StreamMaxLength')) - 2);
  // A MaxScanTime hit is a "FOUND" (a refusal of the file): the worker must always give up first, with margin.
  assert.ok(
    Number(directive(CLAMD, 'MaxScanTime')) >= largest + 5 * 60_000,
    'MaxScanTime is at least five minutes above the longest verdict wait',
  );
  assert.ok(
    product(windows, 'HIGHLIGHT_SCAN_WINDOW_ALLOWANCE_MS') > waitMs(1536 * 1024 * 1024),
    'each extra window earns more than its verdict wait',
  );
  const budget = product(check, 'HIGHLIGHT_UPLOAD_CHECK_BUDGET_MS');
  assert.ok(budget >= 2 * largest, 'the retry window holds a second try after a full wait');
  assert.ok(
    product(upload, 'HIGHLIGHT_UPLOAD_VALIDATING_STUCK_MS') > budget,
    'the backstop is behind the retry window',
  );
});

test('the worker finds the scanner by the service name and port the compose files and clamd.conf declare', () => {
  const check = raw(`${HIGHLIGHT}/upload-check/constants/highlight-upload-check.constants.ts`);
  assert.match(check, /HIGHLIGHT_CLAMD_HOST = 'highlight-clamav';/u);
  assert.match(check, new RegExp(`HIGHLIGHT_CLAMD_PORT = ${directive(CLAMD, 'TCPSocket')};`, 'u'));
});

test('freshclam tells clamd to load a new database (an update during start was never picked up)', () => {
  assert.match(FRESHCLAM, /^NotifyClamd \/etc\/claw-clamav\/clamd\.conf$/mu);
});

test('the entry point starts clamd, waits until it answers, and only then starts freshclam', () => {
  // NotifyClamd needs a listening clamd: freshclam started first updated the files, got "Connection refused" and
  // clamd stayed on the old database (reproduced on the pinned image: loaded 28197 with 28200 on disk).
  const clamd = ENTRYPOINT.indexOf('\nclamd --foreground --config-file=');
  const wait = ENTRYPOINT.indexOf('\nuntil clamdcheck.sh');
  const freshclam = ENTRYPOINT.indexOf('\nfreshclam --daemon ');
  const watch = ENTRYPOINT.indexOf('\nwhile kill -0 "$CLAMD_PID"');
  assert.ok(clamd > 0 && wait > clamd, 'clamd starts, then the wait');
  assert.ok(freshclam > wait, 'freshclam starts only after the wait');
  assert.ok(watch > freshclam, 'the "either stops" watch follows');
  const loop = ENTRYPOINT.slice(wait, freshclam);
  assert.match(loop, /kill -0 "\$CLAMD_PID"/u, 'a dead clamd ends the wait');
  assert.match(loop, /-ge "\$CLAMD_WAIT_SECONDS"/u, 'the wait is bounded');
  assert.equal(loop.match(/^\s*exit 1$/gmu)?.length, 2, 'both give up so the container restarts');
  assert.match(
    ENTRYPOINT.slice(0, wait),
    /^trap stop TERM INT$/mu,
    'a stop during the wait is handled',
  );
  assert.match(
    ENTRYPOINT.slice(watch),
    /kill -0 "\$CLAMD_PID" 2>\/dev\/null && kill -0 "\$FRESHCLAM_PID"/u,
  );
});

test('the wait for clamd covers the start period and ends inside the deployer health wait', () => {
  const check = parse(raw('docker/docker-compose.prod.services.yml')).services['highlight-clamav']
    .healthcheck;
  const seconds = (value) => Number(String(value).replace(/s$/u, ''));
  const bound = Number(/^CLAMD_WAIT_SECONDS=(\d+)$/mu.exec(ENTRYPOINT)?.[1]);
  assert.ok(bound >= seconds(check.start_period), 'never gives up inside the start period');
  const deployer = Number(
    /CLAW_DEPLOY_HEALTH_TIMEOUT:-(\d+)/u.exec(raw('scripts/deploy-prod.sh'))?.[1],
  );
  assert.ok(bound < deployer, `${bound}s fits the ${deployer}s health wait`);
});

test('freshclam keeps the signatures fresh and never loads a bad database', () => {
  assert.equal(directive(FRESHCLAM, 'DatabaseDirectory'), '/var/lib/clamav');
  assert.equal(directive(FRESHCLAM, 'DatabaseMirror'), 'database.clamav.net');
  assert.equal(directive(FRESHCLAM, 'TestDatabases'), 'yes');
  const checks = Number(directive(FRESHCLAM, 'Checks'));
  assert.ok(checks >= 4 && checks <= 24, 'several checks a day, never more than ClamAV allows');
});

test('the entry point runs unprivileged, empties the scratch folder, runs both daemons and exits when either stops', () => {
  assert.match(ENTRYPOINT, /^#!\/bin\/sh\n/u);
  assert.match(ENTRYPOINT, /^set -eu$/mu);
  assert.match(ENTRYPOINT, /find "\$SCRATCH" -mindepth 1 -delete/u);
  assert.match(ENTRYPOINT, /freshclam --daemon --foreground --stdout --config-file=/u);
  assert.match(ENTRYPOINT, /clamd --foreground --config-file=/u);
  assert.match(
    ENTRYPOINT,
    /exit 1\n$/u,
    'it ends in a failure so the restart policy starts the container again',
  );
  assert.doesNotMatch(ENTRYPOINT, /\bsudo\b|\bchmod 777\b|--user|setuid/u);
});

// --- deploy readiness (ADR-259) -------------------------------------------------------------------------------------
const PROD_COMPOSE = parse(raw('docker/docker-compose.prod.services.yml'));
const DEPLOYER = raw('scripts/deploy-prod.sh');

test('the signatures survive a recreate: a named volume the deployer never removes, fetched only when empty', () => {
  const scanner = PROD_COMPOSE.services['highlight-clamav'];
  assert.ok(
    scanner.volumes.includes('highlight-clamav-data:/var/lib/clamav'),
    'signatures on a named volume',
  );
  assert.ok(
    'highlight-clamav-data' in PROD_COMPOSE.volumes,
    'declared as a volume of the production file',
  );
  assert.equal(
    PROD_COMPOSE.volumes['highlight-clamav-data'].external,
    undefined,
    'compose creates it',
  );
  // A recreate (the deployer force-recreates it) keeps the volume: the deployer never removes a volume.
  const code = DEPLOYER.split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .join('\n');
  assert.doesNotMatch(code, /docker volume rm|compose[^\n]*\bdown\b|--volumes|\bdown -v\b/u);
  // The entry point downloads only when the volume holds no database, so a restart never hits the mirror.
  assert.match(
    ENTRYPOINT,
    /if \[ ! -f "\$DATABASE\/main\.cvd" \] && \[ ! -f "\$DATABASE\/main\.cld" \]; then\n {2}echo "no signatures on the volume: downloading them"\n {2}freshclam --foreground/u,
  );
  assert.match(
    ENTRYPOINT,
    /find "\$SCRATCH" -mindepth 1 -delete/u,
    'only the scratch folder is emptied',
  );
  assert.doesNotMatch(
    ENTRYPOINT,
    /rm -rf? "?\$DATABASE|find "\$DATABASE"/u,
    'signatures are never deleted',
  );
});

test('the scanner health check allows the signature load, inside the deployer health wait', () => {
  const check = PROD_COMPOSE.services['highlight-clamav'].healthcheck;
  const seconds = (value) => Number(String(value).replace(/s$/u, ''));
  // The signatures load in 60 to 90 s (measured); the start period is at least double that.
  assert.ok(seconds(check.start_period) >= 120, 'start period covers a signature load with margin');
  // The deployer waits CLAW_DEPLOY_HEALTH_TIMEOUT (default 420 s) for it, so the check settles inside the wait,
  // and a scanner that never loads is a failed deployment, not a hang.
  const timeout = Number(/CLAW_DEPLOY_HEALTH_TIMEOUT:-(\d+)/u.exec(DEPLOYER)?.[1]);
  assert.ok(timeout > 0, 'the health timeout default was read');
  const worst =
    seconds(check.start_period) +
    seconds(check.interval) * Number(check.retries) +
    seconds(check.timeout);
  assert.ok(
    worst <= timeout,
    `${worst}s (start period + retries) fits the ${timeout}s health wait`,
  );
});

test('no installer, example file or compose file ever turns file-service virus scanning off', () => {
  for (const file of ['scripts/install.sh', 'scripts/install.ps1', '.env.example']) {
    const text = raw(file);
    assert.match(text, /^CLAMAV_ENABLED=true\r?$/mu, `${file} writes CLAMAV_ENABLED=true`);
    assert.doesNotMatch(text, /^\s*#?\s*CLAMAV_ENABLED\s*=\s*(false|0|no|off)\b/imu, file);
  }
  for (const file of [
    'docker/docker-compose.prod.services.yml',
    'docker/docker-compose.dev.services.yml',
    'docker/docker-compose.prod.databases.yml',
    'docker/docker-compose.dev.databases.yml',
    'docker/docker-compose.feedback-e2e.yml',
  ]) {
    assert.doesNotMatch(
      raw(file),
      /CLAMAV_ENABLED['"]?\s*[:=]\s*['"]?(false|0|no|off)\b/iu,
      `${file} never sets CLAMAV_ENABLED off`,
    );
  }
});

test('the scanner needs no variable, so no installer or production .env writer has anything to add for it', () => {
  for (const [file, compose] of [
    ['docker-compose.prod.services.yml', PROD_COMPOSE],
    ['docker-compose.dev.services.yml', parse(raw('docker/docker-compose.dev.services.yml'))],
  ]) {
    const scanner = compose.services['highlight-clamav'];
    assert.equal(scanner.env_file, undefined, `${file}: no .env`);
    assert.equal(scanner.environment, undefined, `${file}: no variable`);
  }
  // Production never carries the development skip switch (it is refused at boot, and a test fails on the word).
  for (const file of [
    'docker/docker-compose.prod.services.yml',
    'scripts/install.sh',
    'scripts/install.ps1',
    'scripts/prod-required-env.manifest',
  ]) {
    assert.doesNotMatch(raw(file), /HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP/u, file);
  }
});

test('an archive member over MaxFileSize is never skipped: MaxFileSize is not below MaxScanSize, and the image is digest-pinned', () => {
  // Measured on the pinned image (1.5.2 and 1.5.5): a member of an archive above MaxFileSize is skipped and the reply is
  // "stream: OK" even with AlertExceedsMax yes; only a scan above MaxScanSize is reported. So MaxFileSize must not be
  // below MaxScanSize (ADR-259 decision 8; the same rule guards file-service's scanner, ADR-262).
  assert.ok(Number(directive(CLAMD, 'MaxFileSize')) >= Number(directive(CLAMD, 'MaxScanSize')));
  assert.equal(directive(CLAMD, 'AlertExceedsMax'), 'yes');
  assert.match(
    PROD_COMPOSE.services['highlight-clamav'].image,
    /^clamav\/clamav-debian:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/u,
    'version and digest, never a floating tag',
  );
});
