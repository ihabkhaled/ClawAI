// Guards for the backup (scripts/backup, infra/backup) and the outside uptime check. The behaviour tests run the real
// scripts against fake docker, rclone, age, zstd and flock (helpers/backup-fakes.mjs). The full round trip with real
// databases needs docker and is run by hand: bash scripts/backup/restore-proof.sh
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import {
  DEFAULT_CONTAINERS,
  HOST_ID,
  bashBinary,
  filesUnder,
  makeWorld,
  readWorld,
  remoteRoot,
  remoteRuns,
  run,
} from './helpers/backup-fakes.mjs';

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

const worlds = [];
const world = (options) => {
  const dir = makeWorld(options);
  worlds.push(dir);
  return dir;
};
after(() => {
  for (const dir of worlds) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const output = (result) => `${result.stdout}\n${result.stderr}`;
const onlyRun = (dir) => {
  const runs = remoteRuns(dir);
  assert.equal(runs.length, 1, `expected one run, got ${runs.join(', ')}`);
  return runs[0];
};
const runFiles = (dir, id) => readdirSync(`${remoteRoot(dir)}/${id}`).sort();
const status = (dir) => JSON.parse(readWorld(dir, 'state/status.json'));

const HOST_FILE = `HOST-${HOST_ID}`;
const EXPECTED_FILES = [
  HOST_FILE,
  'MANIFEST.sha256',
  'env.zst.age',
  'mongo__claw-mongodb__db__admin.archive.zst.age',
  'mongo__claw-mongodb__db__claw_audit.archive.zst.age',
  'mongo__claw-mongodb__db__claw_client_logs.archive.zst.age',
  'mongo__claw-mongodb__db__claw_server_logs.archive.zst.age',
  'pg__claw-firecrawl-postgres__db__claw_app.dump.zst.age',
  'pg__claw-firecrawl-postgres__globals.sql.zst.age',
  'pg__claw-pg-chat__db__claw_app.dump.zst.age',
  'pg__claw-pg-chat__globals.sql.zst.age',
  'rabbitmq__claw-rabbitmq__definitions.json.zst.age',
  'redis__claw-redis.rdb.zst.age',
  'volume__file-storage-data.tar.zst.age',
  'volume__watchdog-archive-data.tar.zst.age',
];

test('every backup shell script parses and has LF line endings', () => {
  assert.ok(scripts.length >= 6);
  for (const script of scripts) {
    const result = spawnSync(bashBinary, ['-n', script], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${script}: ${result.stderr}`);
    assert.ok(!read(script).includes('\r'), `${script} has CRLF line endings`);
  }
});

describe('a good run', () => {
  let dir;
  let result;
  let id;
  let backupCommands;
  test('backs up every database kind, is named by date, release and kind, and succeeds', () => {
    dir = world();
    result = run(dir, 'claw-backup.sh');
    backupCommands = readWorld(dir, 'exec.log');
    assert.equal(result.status, 0, output(result));
    id = onlyRun(dir);
    assert.match(id, /^\d{4}-\d{2}-\d{2}T\d{4}Z_v9\.8\.7_daily$/u);
    assert.deepEqual(runFiles(dir, id), [...EXPECTED_FILES].sort());
    assert.equal(status(dir).lastRunOk, true);
    assert.equal(status(dir).lastRunId, id);
  });

  test('every file went through zstd and then age, and the manifest holds its sha256', () => {
    const manifest = readFileSync(`${remoteRoot(dir)}/${id}/MANIFEST.sha256`, 'utf8');
    assert.ok(
      manifest.startsWith(`# host ${HOST_ID}\n`),
      'the manifest does not say which server made it',
    );
    for (const file of EXPECTED_FILES.filter((name) => name.endsWith('.age'))) {
      const bytes = readFileSync(`${remoteRoot(dir)}/${id}/${file}`);
      assert.equal(
        bytes.subarray(0, 4).toString(),
        'A:Z:',
        `${file} was not compressed, then encrypted`,
      );
      assert.ok(
        manifest.includes(`${createHash('sha256').update(bytes).digest('hex')}  ${file}\n`),
        file,
      );
    }
    assert.match(readWorld(dir, 'zstd.log'), /-T2 -12/u);
  });

  test('the manifest is uploaded last', () => {
    const uploads = readWorld(dir, 'rclone.log')
      .split('\n')
      .filter((line) => line.startsWith('rcat '));
    assert.match(uploads.at(-1), /MANIFEST\.sha256$/u);
  });

  test('nothing is left on the server disk: only the lock, status, inventory and last success', () => {
    assert.deepEqual(filesUnder(`${dir}/state`).sort(), [
      'inventory',
      'last-success',
      'lock',
      'status.json',
    ]);
    assert.deepEqual(
      readdirSync(`${dir}/state`).filter((name) => name.startsWith('tmp.')),
      [],
    );
  });

  const restore = (extra = []) =>
    run(
      dir,
      'claw-restore.sh',
      ['restore', `${dir}/download`, '--identity', `${dir}/key.txt`, ...extra],
      { CLAW_BACKUP_HELPER_IMAGE: 'fake' },
    );
  const confirmEach = (names) => names.flatMap((name) => ['--confirm-overwrite', name]);
  const forget = () => {
    for (const path of ['restored', 'restore.log', 'docker.log', 'exec.log', 'decrypted-once']) {
      rmSync(`${dir}/${path}`, { recursive: true, force: true });
    }
  };
  const TARGETS = [
    'test-claw-pg-chat',
    'test-claw-firecrawl-postgres',
    'test-claw-mongodb',
    'test-claw-redis',
    'test-claw-rabbitmq',
    'test-file-storage-data',
    'test-watchdog-archive-data',
  ];

  test('restore without a confirmation writes nothing and prints what it would overwrite', () => {
    const fetched = run(dir, 'claw-restore.sh', ['fetch', 'latest:daily', `${dir}/download`]);
    assert.equal(fetched.status, 0, output(fetched));
    writeFileSync(`${dir}/key.txt`, 'fake identity\n');
    const targets = DEFAULT_CONTAINERS.map((line) => `test-${line}`);
    writeFileSync(`${dir}/containers`, `${[...DEFAULT_CONTAINERS, ...targets].join('\n')}\n`);
    for (const mode of [['--prefix', 'test-'], ['--overwrite-live']]) {
      forget();
      const result = restore(mode);
      assert.equal(result.status, 3, output(result));
      assert.equal(readWorld(dir, 'restore.log'), '');
      assert.equal(readWorld(dir, 'docker.log'), '');
      assert.deepEqual(filesUnder(`${dir}/restored`), []);
      for (const warning of [
        /DROPS and recreates postgres database claw_app/u,
        /creates and ALTERS roles/u,
        /drops and replaces the collections of mongo database claw_audit/u,
        /replaces the redis data file and restarts it/u,
        /imports users, vhosts, queues and policies/u,
        /volume \S*file-storage-data: unpacks files over its content/u,
      ]) {
        assert.match(result.stdout, warning);
      }
    }
  });

  test('a confirmation allows exactly the named target, for every destructive path', () => {
    for (const target of TARGETS) {
      forget();
      const result = restore(['--prefix', 'test-', ...confirmEach([target])]);
      assert.equal(result.status, 3, `${target}: ${output(result)}`);
      const touched = `${readWorld(dir, 'restore.log')}\n${readWorld(dir, 'docker.log')}`;
      assert.match(touched, new RegExp(target, 'u'), `${target} was confirmed but not restored`);
      for (const other of TARGETS.filter((name) => name !== target)) {
        assert.ok(!touched.includes(other), `confirming ${target} also wrote into ${other}`);
      }
    }
  });

  test('a wrong or unprefixed confirmation stops before anything is written', () => {
    for (const name of ['claw-pg-chat', 'test-claw-pg-cha', 'test-']) {
      forget();
      const result = restore(['--prefix', 'test-', ...confirmEach(['test-claw-redis', name])]);
      assert.equal(result.status, 1, output(result));
      assert.match(output(result), /names no target of this restore; nothing was done/u);
      assert.equal(readWorld(dir, 'restore.log') + readWorld(dir, 'docker.log'), '');
    }
  });

  const written = () =>
    readWorld(dir, 'restore.log') + readWorld(dir, 'docker.log') + readWorld(dir, 'exec.log');

  test('one unreadable file stops the restore before anything is dropped or written', () => {
    for (const file of [
      'pg__claw-pg-chat__db__claw_app',
      'mongo__claw-mongodb__db__claw_audit',
      'redis__',
      'volume__',
    ]) {
      forget();
      const result = run(
        dir,
        'claw-restore.sh',
        [
          'restore',
          `${dir}/download`,
          '--identity',
          `${dir}/key.txt`,
          '--prefix',
          'test-',
          ...confirmEach(TARGETS),
        ],
        { CLAW_BACKUP_HELPER_IMAGE: 'fake', FAKE_AGE_FAIL: file },
      );
      assert.equal(result.status, 1, output(result));
      assert.match(output(result), /cannot decrypt or decompress .*; nothing was written/u);
      assert.equal(written(), '', `${file}: something was written`);
    }
  });

  test('only files listed in the manifest are restored', () => {
    forget();
    const extra = `${dir}/download/pg__claw-pg-chat__db__leftover.dump.zst.age`;
    writeFileSync(extra, 'A:Z:half a du');
    const result = restore(['--prefix', 'test-', ...confirmEach(['test-claw-pg-chat'])]);
    assert.equal(result.status, 3, output(result));
    assert.match(result.stdout, /ignored, not in the manifest: pg__claw-pg-chat__db__leftover/u);
    assert.doesNotMatch(result.stdout, /database leftover/u);
    assert.ok(!written().includes('leftover'));
    rmSync(extra);
  });

  test('fetch refuses a folder that is not empty', () => {
    const result = run(dir, 'claw-restore.sh', ['fetch', 'latest', `${dir}/download`]);
    assert.equal(result.status, 1, output(result));
    assert.match(output(result), /is not an empty folder/u);
  });

  test('an interrupted redis restore leaves no plaintext behind and starts the container again', () => {
    forget();
    mkdirSync(`${dir}/scratch`, { recursive: true });
    const result = run(
      dir,
      'claw-restore.sh',
      [
        'restore',
        `${dir}/download`,
        '--identity',
        `${dir}/key.txt`,
        '--prefix',
        'test-',
        '--only',
        'redis__*',
        ...confirmEach(['test-claw-redis']),
      ],
      { FAKE_KILL_ON_CP: '1', TMPDIR: `${dir}/scratch` },
    );
    assert.equal(result.status, 143, output(result));
    assert.deepEqual(filesUnder(`${dir}/scratch`), []);
    assert.deepEqual(readdirSync(`${dir}/scratch`), []);
    assert.match(readWorld(dir, 'docker.log'), /stop test-claw-redis\nstart test-claw-redis/u);
  });

  test('a .env that could not be written in full is removed', () => {
    forget();
    const target = `${dir}/half.env`;
    const result = run(
      dir,
      'claw-restore.sh',
      [
        'restore',
        `${dir}/download`,
        '--identity',
        `${dir}/key.txt`,
        '--prefix',
        'test-',
        '--only',
        'env.zst.age',
        '--env-out',
        target,
      ],
      { FAKE_AGE_FAIL_SECOND: 'env.zst.age' },
    );
    assert.notEqual(result.status, 0, output(result));
    assert.ok(!existsSync(target), 'half a .env was left on disk');
  });

  test('restore reads the same names back and feeds each tool the original bytes', () => {
    forget();
    const result = restore([
      '--prefix',
      'test-',
      '--env-out',
      `${dir}/restored.env`,
      ...confirmEach(TARGETS),
    ]);
    assert.equal(result.status, 0, output(result));
    assert.equal(readWorld(dir, 'restored.env'), 'ENCRYPTION_KEY=proof-only-value\n');
    const fed = filesUnder(`${dir}/restored`).map((file) => readWorld(dir, `restored/${file}`));
    for (const original of [
      'dump of claw-pg-chat claw_app',
      'globals of claw-pg-chat',
      'mongo archive of --db=claw_server_logs',
      'REDIS rdb of claw-redis',
      '{"users":[]}',
    ]) {
      assert.ok(fed.includes(original), `restore did not deliver: ${original}`);
    }
    assert.match(
      readWorld(dir, 'docker.log'),
      /stop test-claw-redis\ncp [^\n]+ test-claw-redis:\/data\/dump\.rdb\nstart test-claw-redis/u,
    );
  });

  test('for every kind, the restore command matches the format the backup command wrote', () => {
    const backedUp = backupCommands;
    const restoredWith = readWorld(dir, 'restore.log');
    // Compression is zstd on the host only: no tool may compress or expect compressed input itself.
    for (const commands of [backedUp, restoredWith]) {
      assert.doesNotMatch(commands, /--gzip|\bgzip\b|\s-x?p?z[a-z]*f\b/u);
    }
    assert.match(backedUp, /pg_dump -U [^\n]* -Fc -Z0 /u);
    assert.match(restoredWith, /pg_restore -U [^\n]* --create --exit-on-error/u);
    assert.match(backedUp, /pg_dumpall -U [^\n]* --globals-only/u);
    assert.match(restoredWith, /psql -q -U [^\n]* -f -/u);
    assert.match(
      backedUp,
      /bash mongodump --quiet --archive --numParallelCollections=1 --db=claw_audit/u,
    );
    assert.match(restoredWith, /bash mongorestore --quiet --archive --drop/u);
    assert.match(backedUp, /BGSAVE/u);
    assert.match(backedUp, /rabbitmqctl -q export_definitions -/u);
    // rabbitmqctl does not read stdin ("File - does not exist"), so it gets a file made from the stream.
    assert.match(restoredWith, /rabbitmqctl -q import_definitions "\$file"/u);
    assert.match(read('scripts/backup/claw-backup.sh'), /tar -C "\$1" --numeric-owner -cf - \./u);
    assert.match(restoredWith, /--entrypoint tar [^\n]* -xpf -/u);
  });

  test('every file name a run writes has a restore path', () => {
    const restore = read('scripts/backup/claw-restore.sh');
    const patterns = [...restore.matchAll(/=~ (\^[^ ]+\$) \]\]/gu)].map(
      ([, source]) => new RegExp(source, 'u'),
    );
    for (const file of EXPECTED_FILES.filter(
      (name) => name.endsWith('.age') && name !== 'env.zst.age',
    )) {
      assert.ok(
        patterns.some((pattern) => pattern.test(file)),
        `claw-restore.sh cannot restore ${file}`,
      );
    }
    assert.match(restore, /\$DIR\/env\.zst\.age/u);
    assert.match(restore, /age -d -i "\$IDENTITY" "\$1" \| zstd -q -d -c/u);
  });
});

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

  test('old runs are kept when the run is not good', () => {
    const dir = world();
    const old = `${remoteRoot(dir)}/2020-01-01T0230Z_v1.0.0_daily`;
    mkdirSync(old, { recursive: true });
    const result = run(dir, 'claw-backup.sh', [], { FAKE_RCAT_FAIL: 'env' });
    assert.equal(result.status, 1, output(result));
    assert.ok(existsSync(old));
  });
});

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

describe('the scripts that run inside redis and rabbitmq', () => {
  const inContainer = (variable, fakeName, fakeBody, env = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'claw-backup-inner-')).replaceAll('\\', '/');
    worlds.push(dir);
    writeFileSync(`${dir}/${fakeName}`, `#!/usr/bin/env bash\n${fakeBody}`, { mode: 0o755 });
    writeFileSync(`${dir}/dump.rdb`, 'REDIS-rdb-bytes');
    return spawnSync(
      bashBinary,
      [
        '-c',
        `bin="$(cygpath -u "$W" 2>/dev/null || echo "$W")"; PATH="$bin:$PATH"; . scripts/backup/backup-lib.sh; sh -c "$${variable}" sh 5`,
      ],
      { encoding: 'utf8', env: { ...process.env, W: dir, ...env } },
    );
  };
  const redisCli = `
echo "$*" >>"$W/cli.log"
echo "auth=$REDISCLI_AUTH" >>"$W/auth.log"
case "$*" in
  *BGSAVE*) echo "Background saving started" ;;
  *INFO*)
    if [ -f "$W/asked" ]; then printf 'rdb_bgsave_in_progress:0\\r\\nrdb_last_bgsave_status:%s\\r\\n' "\${SAVE_STATUS:-ok}";
    else touch "$W/asked"; printf 'rdb_bgsave_in_progress:1\\r\\n'; fi ;;
  *"GET dir"*) printf 'dir\\n%s\\n' "$W" ;;
  *"GET dbfilename"*) printf 'dbfilename\\ndump.rdb\\n' ;;
esac
`;

  test('redis: saves, waits for the save to end, then streams the RDB file; the password is never an argument', () => {
    const result = inContainer('REDIS_DUMP_SCRIPT', 'redis-cli', redisCli, {
      REDIS_PASSWORD: 'proof-only-pass',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'REDIS-rdb-bytes');
    assert.ok(!`${result.stdout}${result.stderr}`.includes('proof-only-pass'));
    assert.doesNotMatch(read('scripts/backup/backup-lib.sh'), /redis-cli[^\n]*\s-a\s/u);
  });

  test('redis: a failed save is a failed dump', () => {
    const result = inContainer('REDIS_DUMP_SCRIPT', 'redis-cli', redisCli, { SAVE_STATUS: 'err' });
    assert.equal(result.status, 1, result.stdout);
    assert.equal(result.stdout, '');
  });

  test('rabbitmq: only a JSON document counts as the definitions', () => {
    const good = inContainer('RABBIT_DUMP_SCRIPT', 'rabbitmqctl', 'printf \'{"queues":[]}\\n\'');
    assert.equal(good.status, 0, good.stderr);
    assert.equal(good.stdout, '{"queues":[]}\n');
    const banner = inContainer('RABBIT_DUMP_SCRIPT', 'rabbitmqctl', 'echo "Exporting definitions"');
    assert.equal(banner.status, 1);
    assert.equal(banner.stdout, '');
  });
});

describe('the restore proof cannot reach real containers', () => {
  /** Runs restore-proof.sh against a fake host docker that records every call. */
  function proof({ innerId = 'inner', innerObjects = '', env = {} } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'claw-proof-')).replaceAll('\\', '/');
    worlds.push(dir);
    writeFileSync(
      `${dir}/docker`,
      `#!/usr/bin/env bash
echo "$*" >>"$W/calls.log"
case "$*" in
  "info -f"*) echo host ;;
  exec\\ *"docker info -f"*) echo ${innerId} ;;
  exec\\ *"docker ps -aq"*) printf '%s' "${innerObjects}" ;;
  exec\\ *"docker build"*) exit 1 ;;
  "image inspect"*) exit 1 ;;
esac
`,
      { mode: 0o755 },
    );
    const result = spawnSync(
      bashBinary,
      [
        '-c',
        'bin="$(cygpath -u "$W" 2>/dev/null || echo "$W")"; export PATH="$bin:$PATH"; exec bash scripts/backup/restore-proof.sh',
      ],
      { encoding: 'utf8', timeout: 60_000, env: { ...process.env, W: dir, ...env } },
    );
    return { result, calls: readWorld(dir, 'calls.log').split('\n').filter(Boolean) };
  }

  test('on the host it only ever creates, enters and removes its own nested daemon', () => {
    const { result, calls } = proof();
    assert.notEqual(result.status, 0, 'the fake stops the proof at the image build');
    const dind = /^run -d --privileged --name (cbproof-dind-\d+) /u.exec(calls[1])?.[1];
    assert.ok(dind, calls.join('\n'));
    assert.doesNotMatch(calls[1], /docker\.sock:|\/var\/lib\/docker|--network[= ]host|--pid/u);
    for (const call of calls) {
      assert.ok(
        call === 'info -f {{.ID}}' ||
          call === calls[1] ||
          call === `rm -f -v ${dind}` ||
          call.startsWith(`exec -i ${dind} docker `) ||
          call.startsWith('image inspect '),
        `a command reached the host daemon: ${call}`,
      );
    }
  });

  test('it refuses, before creating anything, on a host with real backups', () => {
    const marker = mkdtempSync(join(tmpdir(), 'claw-marker-')).replaceAll('\\', '/');
    worlds.push(marker);
    const { result, calls } = proof({ env: { CLAW_PROOF_EXTRA_MARKER: marker } });
    assert.equal(result.status, 1, output(result));
    assert.match(result.stderr, /REFUSED/u);
    assert.deepEqual(calls, []);
    assert.match(read('scripts/backup/restore-proof.sh'), /for marker in \/etc\/claw-backup /u);
  });

  test('it refuses when the nested daemon is the host daemon or is not empty', () => {
    for (const options of [{ innerId: 'host' }, { innerObjects: 'abc123' }]) {
      const { result, calls } = proof(options);
      assert.equal(result.status, 1, output(result));
      assert.match(result.stderr, /isolation not proven/u);
      assert.ok(
        !calls.some((call) => / docker (run|build|volume create)/u.test(call)),
        calls.join('\n'),
      );
    }
  });

  test('inside it, discovery is still limited to its own cbproof- containers', () => {
    const script = read('scripts/backup/restore-proof.sh');
    assert.match(script, /^CLAW_BACKUP_CONTAINER_FILTER=\^cbproof-$/mu);
    assert.match(script, /^CLAW_BACKUP_COMPOSE_PROJECT=cbproof$/mu);
    assert.match(script, /^docker\(\) \{ command docker exec -i "\$DIND" docker "\$@"; \}$/mu);
  });
});

describe('what the files must keep saying', () => {
  test('every pipeline compresses with zstd before age, and there is only one pipeline', () => {
    const library = read('scripts/backup/backup-lib.sh');
    assert.match(library, /"\$@" <\/dev\/null \| zstd -q \$CLAW_BACKUP_ZSTD_ARGS \| age -R /u);
    const code = scripts
      .filter((path) => !path.endsWith('restore-proof.sh'))
      .map(read)
      .join('\n');
    assert.equal(code.match(/\bage -R\b/gu)?.length, 1, 'a second encryption path would skip zstd');
    const backup = read('scripts/backup/claw-backup.sh');
    assert.doesNotMatch(backup, /^\s*age |\| *age /mu);
    assert.doesNotMatch(backup, /\bgzip\b|--gzip/u);
    assert.match(library, /pg_dump -U [^\n]* -Fc -Z0 /u);
  });

  test('no backup is stored on the server and every dump is streamed', () => {
    const backup = read('scripts/backup/claw-backup.sh');
    assert.doesNotMatch(backup, /CLAW_BACKUP_DIR|\brc (copy|copyto|move)\b|age [^\n]*-o /u);
    assert.match(backup, /stream_to_remote "\$REMOTE_RUN\/\$name"/u);
    assert.match(read('scripts/backup/backup-lib.sh'), /\| rc rcat "\$dest"/u);
    for (const file of ['infra/backup/claw-backup.service', 'infra/backup/install-backup.sh']) {
      assert.doesNotMatch(read(file), /var\/backups/u, file);
    }
    assert.match(read('infra/backup/install-backup.sh'), /for tool in age zstd /u);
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
});
