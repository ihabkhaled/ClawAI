// Guards for the backup (scripts/backup, infra/backup) and the outside uptime check. The behaviour tests run the real
// scripts against fake docker, rclone, age, zstd and flock (helpers/backup-fakes.mjs). The full round trip with real
// databases needs docker and is run by hand: bash scripts/backup/restore-proof.sh
// Part of the backup script tests: retention on Drive. See backup-scripts.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { bashBinary, readWorld, remoteRoot, run } from './helpers/backup-fakes.mjs';
import { HOST_FILE, output, read, scripts, world } from './helpers/backup-suite.mjs';

describe('retention on Drive', () => {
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
  const day = (date) => date.toISOString().slice(0, 10);
  const runId = (date, release = 'v1.0.0', kind = 'daily') =>
    `${day(date)}T0230Z_${release}_${kind}`;
  const daily = (newest, count) =>
    Array.from({ length: count }, (_, i) => runId(new Date(Date.parse(newest) - i * 86_400_000)));

  test('keeps every run of the last 7 days, then the newest of each of 4 older weeks', () => {
    // 40 nights ending Thursday 2026-12-10, and a second run on two of the young days.
    const runs = daily('2026-12-10T02:30:00Z', 40);
    const extra = ['2026-12-10T0100Z_v1.0.0_daily', '2026-12-05T1500Z_v1.0.0_daily'];
    const all = [...runs, ...extra];
    const deleted = retention(
      all.map((id) => [id, 'good']),
      '2026-12-10T03:00:00Z',
    );
    const kept = runs.filter((id) => !deleted.includes(id)).map((id) => id.slice(0, 10));
    assert.deepEqual(kept, [
      // every run younger than 7 days
      '2026-12-10',
      '2026-12-09',
      '2026-12-08',
      '2026-12-07',
      '2026-12-06',
      '2026-12-05',
      '2026-12-04',
      // older: the newest of each of the last 4 weeks that have an older run
      '2026-12-03',
      '2026-11-29',
      '2026-11-22',
      '2026-11-15',
    ]);
    for (const id of extra) {
      assert.ok(!deleted.includes(id), `${id} is younger than 7 days`);
    }
  });

  test('a new run, even a second one on the same day, never removes an earlier good one', () => {
    const before = [
      // The good copy from this morning, then older history.
      '2026-12-10T0230Z_v1.0.0_daily',
      ...daily('2026-12-09T02:30:00Z', 30),
      '2026-11-01T0100Z_v0.9.0_pre-release',
    ].map((id) => [id, 'good']);
    const now = '2026-12-10T12:00:00Z';
    const without = retention(before, now);
    const withFresh = retention([...before, ['2026-12-10T1159Z_v1.0.0_daily', 'good']], now);
    assert.deepEqual(withFresh, without);
    assert.ok(!withFresh.includes('2026-12-10T0230Z_v1.0.0_daily'));
  });

  test('keeps the runs of the last 10 releases for each release kind, apart from the daily ones', () => {
    const releaseRuns = (kind) =>
      Array.from({ length: 14 }, (_, i) =>
        runId(
          new Date(Date.parse('2026-12-10T00:00:00Z') - i * 86_400_000),
          `v1.${100 - i}.0`,
          kind,
        ),
      );
    const pre = releaseRuns('pre-release');
    const post = releaseRuns('post-release');
    // A second pre-release run of the newest release does not take a release away from another one.
    const retry = '2026-12-10T0900Z_v1.100.0_pre-release';
    const deleted = retention(
      [...pre, ...post, retry].map((id) => [id, 'good']),
      '2026-12-10T10:00:00Z',
    );
    assert.deepEqual(deleted, [...pre.slice(10), ...post.slice(10)].sort());
  });

  test('never deletes the newest good run of each kind, however old', () => {
    const deleted = retention(
      [
        ['2025-01-01T0230Z_v1.0.0_daily', 'good'],
        ['2025-01-02T0230Z_v1.0.0_pre-release', 'good'],
        ['2025-01-03T0230Z_v1.0.0_post-release', 'good'],
        ['2026-12-09T0230Z_v1.0.0_daily', 'partial'],
      ],
      '2026-12-10T03:00:00Z',
    );
    assert.deepEqual(deleted, []);
  });

  test('drops a partial run of any kind after 3 days and ignores names it did not make', () => {
    const deleted = retention(
      [
        ['2026-12-10T0230Z_v1.0.0_daily', 'good'],
        ['2026-12-01T0230Z_v1.0.0_daily', 'partial'],
        ['2026-12-02T0230Z_v1.0.0_pre-release', 'partial'],
        ['2026-12-09T0230Z_v1.0.0_post-release', 'partial'],
        ['holiday-photos', 'good'],
        ['20261201T023000Z', 'partial'],
        ['..', 'partial'],
      ],
      '2026-12-10T03:00:00Z',
    );
    assert.deepEqual(deleted, [
      '2026-12-01T0230Z_v1.0.0_daily',
      '2026-12-02T0230Z_v1.0.0_pre-release',
    ]);
  });

  test('once older than 7 days, only the newest run of a week stays', () => {
    const deleted = retention(
      [
        ['2026-11-30T0230Z_v1.0.0_daily', 'good'],
        ['2026-12-01T0230Z_v1.0.0_daily', 'good'],
        ['2026-12-20T0230Z_v1.0.0_daily', 'good'],
      ],
      '2026-12-20T03:00:00Z',
    );
    assert.deepEqual(deleted, ['2026-11-30T0230Z_v1.0.0_daily']);
  });

  /** Old runs on the remote: two of this server, one of another, one that says nothing. */
  function oldRuns(dir) {
    const make = (id, marker) => {
      const path = `${remoteRoot(dir)}/${id}`;
      mkdirSync(path, { recursive: true });
      writeFileSync(`${path}/MANIFEST.sha256`, '');
      if (marker) {
        writeFileSync(`${path}/${marker}`, '');
      }
      return path;
    };
    return {
      mineOlder: make('2020-01-01T0230Z_v1.0.0_daily', HOST_FILE),
      mineNewer: make('2020-02-01T0230Z_v1.0.0_daily', HOST_FILE),
      other: make('2019-01-01T0230Z_v1.0.0_daily', 'HOST-otherhost0000000'),
      unmarked: make('2019-02-01T0230Z_v1.0.0_daily'),
    };
  }
  const ONE_WEEK = { config: 'CLAW_BACKUP_KEEP_WEEKLY=1' };

  test('a complete run prunes only old runs of this server', () => {
    const dir = world(ONE_WEEK);
    const paths = oldRuns(dir);
    const result = run(dir, 'claw-backup.sh');
    assert.equal(result.status, 0, output(result));
    assert.ok(!existsSync(paths.mineOlder), output(result));
    assert.ok(
      existsSync(paths.mineNewer),
      'the newest older run of this server takes the weekly place',
    );
    assert.ok(existsSync(paths.other), "another server's run was pruned");
    assert.ok(existsSync(paths.unmarked), 'a run of unknown origin was pruned');
  });

  test('--no-prune, or a run that is not complete, deletes nothing', () => {
    for (const [args, env, status] of [
      [['--no-prune'], {}, 0],
      [[], { FAKE_RCAT_FAIL: 'redis__' }, 1],
    ]) {
      const dir = world(ONE_WEEK);
      const paths = oldRuns(dir);
      const result = run(dir, 'claw-backup.sh', args, env);
      assert.equal(result.status, status, output(result));
      assert.ok(existsSync(paths.mineOlder), args.join(' '));
      assert.doesNotMatch(readWorld(dir, 'rclone.log'), /^purge /mu);
    }
  });

  test("everything that is removed goes to Drive's trash", () => {
    const library = read('scripts/backup/backup-lib.sh');
    assert.match(library, /--drive-use-trash=true /u);
    assert.doesNotMatch(scripts.map(read).join('\n'), /--drive-use-trash=false/u);
  });

  test('a server without a host id makes one and keeps it', () => {
    const dir = world();
    rmSync(`${dir}/host-id`);
    assert.equal(run(dir, 'claw-backup.sh').status, 0);
    const id = readWorld(dir, 'host-id').trim();
    assert.match(id, /^[0-9a-f]{32}$/u);
    assert.equal(run(dir, 'claw-backup.sh', ['--release', 'v2.0.0']).status, 0);
    assert.equal(readWorld(dir, 'host-id').trim(), id);
    assert.match(read('infra/backup/install-backup.sh'), /^host_id >\/dev\/null /mu);
  });
});
