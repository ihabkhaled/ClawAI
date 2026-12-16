// Guards for the backup (scripts/backup, infra/backup) and the outside uptime check. The behaviour tests run the real
// scripts against fake docker, rclone, age, zstd and flock (helpers/backup-fakes.mjs). The full round trip with real
// databases needs docker and is run by hand: bash scripts/backup/restore-proof.sh
// This file holds the good run, the scripts inside redis and rabbitmq, the restore proof guard and the file guards;
// backup-scripts-<part>.test.mjs hold the other suites so they run in parallel.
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
import process from 'node:process';
import { describe, test } from 'node:test';

import {
  DEFAULT_CONTAINERS,
  HOST_ID,
  bashBinary,
  filesUnder,
  readWorld,
  remoteRoot,
  run,
} from './helpers/backup-fakes.mjs';
import {
  EXPECTED_FILES,
  allFiles,
  onlyRun,
  output,
  read,
  runFiles,
  scripts,
  status,
  world,
  worlds,
} from './helpers/backup-suite.mjs';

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
