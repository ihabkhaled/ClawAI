// Guards for the nightly backup (scripts/backup, infra/backup) and the outside uptime check.
// The full round trip needs docker and is run by hand: bash scripts/backup/restore-proof.sh
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

const read = (path) => readFileSync(path, 'utf8');
const scripts = [
  ...readdirSync('scripts/backup').map((name) => `scripts/backup/${name}`),
  ...readdirSync('infra/backup')
    .filter((name) => name.endsWith('.sh'))
    .map((name) => `infra/backup/${name}`),
];
const allFiles = [
  ...scripts,
  ...readdirSync('infra/backup').map((name) => `infra/backup/${name}`),
  '.github/workflows/uptime-check.yml',
];

/** Runs the pure retention function: which run ids are deleted at `now`. */
function retention(runs, now) {
  const input = runs.map(([id, state]) => `${id} ${state}`).join('\n');
  const result = spawnSync(
    bashBinary,
    [
      '-c',
      `set -euo pipefail; . scripts/backup/backup-lib.sh; retention_plan ${Date.parse(now) / 1000}`,
    ],
    { input: `${input}\n`, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split(/\r?\n/u).filter(Boolean).sort();
}

const runId = (date) => `${date.toISOString().slice(0, 10).replaceAll('-', '')}T023000Z`;
const daily = (newest, count) =>
  Array.from({ length: count }, (_, i) => runId(new Date(Date.parse(newest) - i * 86_400_000)));

test('every backup shell script parses and has LF line endings', () => {
  assert.ok(scripts.length >= 6);
  for (const script of scripts) {
    const result = spawnSync(bashBinary, ['-n', script], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${script}: ${result.stderr}`);
    assert.ok(!read(script).includes('\r'), `${script} has CRLF line endings`);
  }
});

test('retention keeps 7 daily and 4 weekly runs and deletes the rest', () => {
  // 40 nights ending Thursday 2026-12-10.
  const runs = daily('2026-12-10T02:30:00Z', 40);
  const deleted = retention(
    runs.map((id) => [id, 'good']),
    '2026-12-10T03:00:00Z',
  );
  const kept = runs.filter((id) => !deleted.includes(id)).map((id) => id.slice(0, 8));
  assert.deepEqual(kept, [
    // the last 7 days
    '20261210',
    '20261209',
    '20261208',
    '20261207',
    '20261206',
    '20261205',
    '20261204',
    // the newest run of the other weeks among the last 4 (Sundays)
    '20261129',
    '20261122',
  ]);
});

test('retention never deletes the newest good run, however old', () => {
  const deleted = retention(
    [
      ['20250101T023000Z', 'good'],
      ['20261209T023000Z', 'partial'],
    ],
    '2026-12-10T03:00:00Z',
  );
  assert.deepEqual(deleted, []);
});

test('retention drops a partial run after 3 days and ignores names it did not make', () => {
  const deleted = retention(
    [
      ['20261210T023000Z', 'good'],
      ['20261201T023000Z', 'partial'],
      ['20261209T023000Z', 'partial'],
      ['holiday-photos', 'good'],
      ['..', 'partial'],
    ],
    '2026-12-10T03:00:00Z',
  );
  assert.deepEqual(deleted, ['20261201T023000Z']);
});

test('retention keeps only the newest run of one day', () => {
  const deleted = retention(
    [
      ['20261210T023000Z', 'good'],
      ['20261210T150000Z', 'good'],
    ],
    '2026-12-10T16:00:00Z',
  );
  assert.deepEqual(deleted, ['20261210T023000Z']);
});

test('rclone is pinned to one version with a checksum per architecture, and verified', () => {
  const installer = read('infra/backup/install-backup.sh');
  assert.match(installer, /^RCLONE_VERSION=\d+\.\d+\.\d+$/mu);
  assert.match(installer, /^RCLONE_SHA256_AMD64=[0-9a-f]{64}$/mu);
  assert.match(installer, /^RCLONE_SHA256_ARM64=[0-9a-f]{64}$/mu);
  assert.match(installer, /sha256sum -c/u);
});

test('no private key, token or client secret is in the backup files', () => {
  for (const file of allFiles) {
    const text = read(file);
    assert.doesNotMatch(text, /AGE-SECRET-KEY-1[0-9A-Z]{20,}/u, file);
    assert.doesNotMatch(text, /"(?:access|refresh)_token"\s*:\s*"[^"]{10,}"/u, file);
    assert.doesNotMatch(text, /GOCSPX-[A-Za-z0-9_-]{10,}/u, file);
    assert.doesNotMatch(text, /\bage1[0-9a-z]{58}\b/u, file);
  }
});

test('the backup only ever writes ciphertext: every capture goes through age', () => {
  const backup = read('scripts/backup/claw-backup.sh');
  assert.match(backup, /"\$@" <\/dev\/null \| encrypt_to "\$file"/u);
  assert.match(backup, /rc copy "\$RUN_DIR" "\$remote_run" --include '\*\.age'/u);
});

test('the units run scripts that exist, with low priority and a memory limit', () => {
  const service = read('infra/backup/claw-backup.service');
  const check = read('infra/backup/claw-backup-check.service');
  for (const unit of [service, check]) {
    const script = /ExecStart=\/bin\/bash \/srv\/clawai\/(\S+)/u.exec(unit)?.[1];
    assert.ok(script && existsSync(script), `missing script ${script}`);
  }
  for (const setting of [
    'Nice=19',
    'IOSchedulingClass=idle',
    'MemoryMax=',
    'ProtectSystem=strict',
  ]) {
    assert.ok(service.includes(setting), `claw-backup.service lost ${setting}`);
  }
  assert.match(read('infra/backup/claw-backup.timer'), /Persistent=true/u);
  assert.match(read('scripts/backup/backup-lib.sh'), /CLAW_BACKUP_MAX_AGE_HOURS:=26/u);
});

test('the uptime check runs on a schedule, retries and needs no secret', () => {
  const workflow = read('.github/workflows/uptime-check.yml');
  assert.match(workflow, /cron: '\*\/\d+ \* \* \* \*'/u);
  assert.match(workflow, /^permissions: \{\}$/mu);
  assert.match(workflow, /ATTEMPTS: '[3-9]'/u);
  assert.doesNotMatch(workflow, /secrets\./u);
  assert.doesNotMatch(workflow, /uses:/u);
});
