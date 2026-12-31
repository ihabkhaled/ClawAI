// Guards for the backup (scripts/backup, infra/backup) and the outside uptime check. The behaviour tests run the real
// scripts against fake docker, rclone, age, zstd and flock (helpers/backup-fakes.mjs). The full round trip with real
// databases needs docker and is run by hand: bash scripts/backup/restore-proof.sh
// Part of the backup script tests: discovery and the coverage guard. See backup-scripts.test.mjs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { describe, test } from 'node:test';

import {
  DEFAULT_CONTAINERS,
  bashBinary,
  readWorld,
  remoteRoot,
  run,
} from './helpers/backup-fakes.mjs';
import { onlyRun, output, runFiles, world } from './helpers/backup-suite.mjs';

describe('discovery and the coverage guard', () => {
  const kindOf = (image, env = 'X=1') => {
    const dir = world({ containers: [`some-name|${image}|${env}|running`] });
    const result = spawnSync(
      bashBinary,
      [
        '-c',
        'bin="$(cygpath -u "$FAKE_WORLD/bin" 2>/dev/null || echo "$FAKE_WORLD/bin")"; PATH="$bin:$PATH"; . scripts/backup/backup-lib.sh; container_kind some-name',
      ],
      { encoding: 'utf8', env: { ...process.env, FAKE_WORLD: dir } },
    );
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };

  test('decides by image and image variables, never by container name', () => {
    assert.equal(kindOf('postgres:17'), 'postgres');
    assert.equal(kindOf('pgvector/pgvector:pg16'), 'postgres');
    assert.equal(kindOf('ghcr.io/firecrawl/nuq-postgres@sha256:abc'), 'postgres');
    assert.equal(kindOf('registry:5000/own/db:1', 'PG_MAJOR=16'), 'postgres');
    assert.equal(kindOf('mongo:7'), 'mongo');
    assert.equal(kindOf('redis:7-alpine'), 'redis');
    assert.equal(kindOf('rabbitmq:3-management-alpine'), 'rabbitmq');
    assert.equal(kindOf('oliver006/redis_exporter:v1'), 'other');
    assert.equal(kindOf('mongo-express:1'), 'other');
    assert.equal(kindOf('nginx:1.27'), 'other');
  });

  test('a new database container is backed up without any list being changed', () => {
    const dir = world({
      containers: [...DEFAULT_CONTAINERS, 'claw-brand-new|redis:7-alpine|X=1|running'],
    });
    const result = run(dir, 'claw-backup.sh');
    assert.equal(result.status, 0, output(result));
    assert.ok(runFiles(dir, onlyRun(dir)).includes('redis__claw-brand-new.rdb.zst.age'));
  });

  test('a volume folder that cannot be reached is read through its own container, never a new one', () => {
    // The security watchdog raises a high alert for every container it does not know.
    const dir = world();
    const result = run(dir, 'claw-backup.sh', [], { FAKE_VOLUME_DIR: 'not-there' });
    assert.equal(result.status, 0, output(result));
    const file = 'volume__file-storage-data.tar.zst.age';
    assert.equal(
      readWorld(dir, `${remoteRoot(dir).slice(dir.length + 1)}/${onlyRun(dir)}/${file}`),
      'A:Z:tar of user-of-the-volume:/srv/data/.',
    );
    assert.equal(readWorld(dir, 'restore.log'), '', 'no container may be started');
  });

  test('a volume nobody can read fails the run instead of being left out', () => {
    const dir = world();
    const env = { FAKE_VOLUME_DIR: 'not-there', FAKE_VOLUME_UNUSED: '1' };
    const result = run(dir, 'claw-backup.sh', [], env);
    assert.equal(result.status, 1, output(result));
    assert.match(output(result), /volume:file-storage-data/u);
    assert.equal(readWorld(dir, 'restore.log'), '', 'no container may be started');
  });

  test('a running database container with no backup file fails the run', () => {
    // Only MongoDB's internal databases: nothing is dumped, so nothing covers the container.
    const dir = world({ mongoDatabases: ['config', 'local'] });
    const result = run(dir, 'claw-backup.sh');
    assert.equal(result.status, 1, output(result));
    assert.match(
      output(result),
      /coverage: mongo container claw-mongodb is running but produced no backup file/u,
    );
  });

  test('a stopped database container, or a kind with none at all, fails the run', () => {
    const dir = world({
      containers: [
        ...DEFAULT_CONTAINERS.filter((line) => !line.startsWith('claw-rabbitmq|')),
        'claw-pg-stopped|postgres:17|PG_MAJOR=17|exited',
      ],
    });
    const result = run(dir, 'claw-backup.sh');
    assert.equal(result.status, 1, output(result));
    assert.match(output(result), /postgres container claw-pg-stopped is 'exited'/u);
    assert.match(output(result), /no running rabbitmq container was found/u);
  });

  test('a database that was in the last good backup and is gone fails the run', () => {
    const dir = world({
      containers: [...DEFAULT_CONTAINERS, 'claw-old|redis:7-alpine|X=1|running'],
    });
    assert.equal(run(dir, 'claw-backup.sh').status, 0);
    writeFileSync(`${dir}/containers`, `${DEFAULT_CONTAINERS.join('\n')}\n`);
    const gone = run(dir, 'claw-backup.sh', ['--release', 'v2.0.0']);
    assert.equal(gone.status, 1, output(gone));
    assert.match(output(gone), /redis:claw-old was in the last good backup and is gone/u);
    const accepted = run(dir, 'claw-backup.sh', ['--release', 'v3.0.0', '--accept-removed']);
    assert.equal(accepted.status, 0, output(accepted));
  });
});
