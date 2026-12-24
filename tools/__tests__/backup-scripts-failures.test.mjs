// Guards for the backup (scripts/backup, infra/backup) and the outside uptime check. The behaviour tests run the real
// scripts against fake docker, rclone, age, zstd and flock (helpers/backup-fakes.mjs). The full round trip with real
// databases needs docker and is run by hand: bash scripts/backup/restore-proof.sh
// Part of the backup script tests: failures are loud and leave nothing behind. See backup-scripts.test.mjs.
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { describe, test } from 'node:test';

import { filesUnder, remoteRoot, run } from './helpers/backup-fakes.mjs';
import { HOST_FILE, onlyRun, output, runFiles, status, world } from './helpers/backup-suite.mjs';

describe('failures are loud and leave nothing behind', () => {
  test('a failed upload fails the run, leaves no file of it and no local copy', () => {
    const dir = world();
    const result = run(dir, 'claw-backup.sh', [], { FAKE_RCAT_FAIL: 'redis__' });
    assert.equal(result.status, 1, output(result));
    const files = runFiles(dir, onlyRun(dir));
    assert.ok(files.includes('PARTIAL.sha256'));
    assert.ok(!files.includes('MANIFEST.sha256'));
    assert.ok(!files.some((file) => file.startsWith('redis__')));
    assert.equal(status(dir).lastRunOk, false);
    assert.match(output(result), /retrying redis:claw-redis \(attempt 2\)/u);
    assert.match(
      output(result),
      /coverage: redis container claw-redis is running but produced no backup file/u,
    );
    assert.deepEqual(filesUnder(`${dir}/state`).sort(), ['lock', 'status.json']);
  });

  test('a dump that dies half way is deleted from Drive, not kept as a backup', () => {
    const dir = world();
    const result = run(dir, 'claw-backup.sh', [], { FAKE_EXEC_FAIL: 'claw-rabbitmq' });
    assert.equal(result.status, 1, output(result));
    assert.ok(!runFiles(dir, onlyRun(dir)).some((file) => file.startsWith('rabbitmq__')));
  });

  test('bytes that differ on Drive fail the run and the file is removed', () => {
    const dir = world();
    const result = run(dir, 'claw-backup.sh', [], { FAKE_CORRUPT: 'env.zst.age' });
    assert.equal(result.status, 1, output(result));
    assert.ok(!runFiles(dir, onlyRun(dir)).includes('env.zst.age'));
    assert.match(output(result), /does not hold the bytes that were sent/u);
  });

  test('a stream whose checksum cannot be computed is deleted, not left unverified', () => {
    const dir = world();
    writeFileSync(`${dir}/bin/sha256sum`, '#!/usr/bin/env bash\ncat >/dev/null\necho broken\n', {
      mode: 0o755,
    });
    const result = run(dir, 'claw-backup.sh');
    assert.equal(result.status, 1, output(result));
    assert.deepEqual(runFiles(dir, onlyRun(dir)), [HOST_FILE]);
  });

  test('a disk below the floor stops the run before anything is sent', () => {
    const dir = world();
    // The fake world's config file sets the floor to 1 MB; the later line wins.
    appendFileSync(`${dir}/backup.env`, '\nCLAW_BACKUP_MIN_FREE_MB=999999999\n');
    const result = run(dir, 'claw-backup.sh', ['--kind', 'pre-release', '--release', '1.2.3']);
    assert.equal(result.status, 1, output(result));
    assert.match(output(result), /Nothing was backed up/u);
    assert.equal(status(dir).lastRunOk, false);
    assert.ok(!existsSync(remoteRoot(dir)) || filesUnder(remoteRoot(dir)).length === 0);
  });

  test('old runs are kept when the run is not good', () => {
    const dir = world();
    const old = `${remoteRoot(dir)}/2020-01-01T0230Z_v1.0.0_daily`;
    mkdirSync(old, { recursive: true });
    const result = run(dir, 'claw-backup.sh', [], { FAKE_RCAT_FAIL: 'env' });
    assert.equal(result.status, 1, output(result));
    assert.ok(existsSync(old));
  });
});
