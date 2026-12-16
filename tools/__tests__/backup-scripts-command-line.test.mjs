// Guards for the backup (scripts/backup, infra/backup) and the outside uptime check. The behaviour tests run the real
// scripts against fake docker, rclone, age, zstd and flock (helpers/backup-fakes.mjs). The full round trip with real
// databases needs docker and is run by hand: bash scripts/backup/restore-proof.sh
// Part of the backup script tests: the command line. See backup-scripts.test.mjs.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { describe, test } from 'node:test';

import { filesUnder, readWorld, remoteRoot, remoteRuns, run } from './helpers/backup-fakes.mjs';
import { onlyRun, output, status, world } from './helpers/backup-suite.mjs';

describe('the command line', () => {
  test('a release run takes --kind and --release, with or without the v', () => {
    const dir = world();
    const result = run(dir, 'claw-backup.sh', ['--kind', 'pre-release', '--release', '1.2.3']);
    assert.equal(result.status, 0, output(result));
    assert.match(onlyRun(dir), /Z_v1\.2\.3_pre-release$/u);
    assert.equal(status(dir).lastRunKind, 'pre-release');
  });

  test('wrong arguments exit 2 and back up nothing', () => {
    const dir = world();
    for (const args of [
      ['--kind', 'weekly'],
      ['--nope'],
      ['--release', 'latest; rm -rf /'],
      ['--release', 'v1_2'],
      ['--timeout', 'soon'],
      ['--lock-wait', '-1'],
      ['--kind'],
    ]) {
      const result = run(dir, 'claw-backup.sh', args);
      assert.equal(result.status, 2, `${args.join(' ')}: ${output(result)}`);
    }
    assert.deepEqual(remoteRuns(dir), []);
  });

  test('a release run with no readable release refuses; a daily one is named unknown', () => {
    const dir = world();
    rmSync(`${dir}/repo/package.json`);
    const release = run(dir, 'claw-backup.sh', ['--kind', 'post-release']);
    assert.equal(release.status, 2, output(release));
    const daily = run(dir, 'claw-backup.sh');
    assert.equal(daily.status, 0, output(daily));
    assert.match(onlyRun(dir), /Z_unknown_daily$/u);
  });

  test('the lock: daily never waits, a release run waits the asked minutes, then exit 75', () => {
    const dir = world();
    const held = { FAKE_FLOCK_HELD: '1' };
    const daily = run(dir, 'claw-backup.sh', [], held);
    assert.equal(daily.status, 75, output(daily));
    const pre = run(dir, 'claw-backup.sh', ['--kind', 'pre-release'], held);
    assert.equal(pre.status, 75, output(pre));
    const short = run(dir, 'claw-backup.sh', ['--kind', 'post-release', '--lock-wait', '2'], held);
    assert.equal(short.status, 75, output(short));
    assert.deepEqual(readWorld(dir, 'flock.log').trim().split('\n'), [
      '-n 9',
      '-w 1800 9',
      '-w 120 9',
    ]);
    assert.deepEqual(remoteRuns(dir), []);
    assert.equal(
      readWorld(dir, 'state/status.json'),
      '',
      'a run that never started must not overwrite the status',
    );
  });

  test('--timeout stops the run with exit 124 and no manifest', () => {
    const dir = world();
    const result = run(dir, 'claw-backup.sh', ['--timeout', '6'], { FAKE_EXEC_SLEEP: '30' });
    assert.equal(result.status, 124, output(result));
    assert.deepEqual(
      filesUnder(remoteRoot(dir)).filter((file) => file.endsWith('MANIFEST.sha256')),
      [],
    );
  });
});
