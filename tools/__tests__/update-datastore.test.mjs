// scripts/ops/update-datastore.sh against a fake docker: what it refuses, what it does in which order, and that a
// failed check stops it with the way back. The real round trip (old patch image -> new one on the same volume) needs
// docker and is rehearsed by hand: docs/11-runbooks/runbook-database-recovery.md.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { after, describe, test } from 'node:test';

import { bashBinary, readWorld } from './helpers/backup-fakes.mjs';

const SCRIPT = 'scripts/ops/update-datastore.sh';

// The world is a folder: "running" and "target" hold the version, "facts" what the store answers, "facts-after" what it
// answers once recreated. Every docker call is appended to docker.log.
const FAKE_DOCKER = `#!/usr/bin/env bash
w="$FAKE_WORLD"
echo "$*" >>"$w/docker.log"
read_file() { cat "$w/$1" 2>/dev/null; }
env_name() { case "$(read_file kind)" in postgres) echo PG_VERSION ;; mongo) echo MONGO_VERSION ;; redis) echo REDIS_VERSION ;; *) echo RABBITMQ_VERSION ;; esac; }
env_lines() { [ "$(read_file kind)" != postgres ] || echo PG_MAJOR=16; echo "$(env_name)=$1"; }
case "$1" in
  compose)
    case " $* " in
      *" ps "*) echo cid ;;
      *" --images "*) echo registry/store:line ;;
      *" --hash "*) echo "$SERVICE_NAME samehash" ;;
      *" config "*)
        path=/data; [ "$(read_file kind)" != rabbitmq ] || path=/var/lib/rabbitmq
        printf 'name: claw\nservices:\n  %s:\n    environment:\n      PASSWORD: proof-only-value\n' "$SERVICE_NAME"
        printf '    volumes:\n      - type: bind\n        source: /etc/x\n        target: /x\n'
        printf '      - type: volume\n        source: store\n        target: %s\n        volume: {}\n' "$path"
        printf 'volumes:\n  store:\n    name: %s\n' "$(read_file declared-volume || echo claw_data)" ;;
      *" up "*) if [ -n "\${FAKE_UP_FAIL:-}" ]; then exit 1; fi; touch "$w/recreated" ;;
    esac ;;
  inspect)
    case "$3" in
      *Mounts*) if [ -f "$w/recreated" ] && [ -f "$w/mounts-after" ]; then cat "$w/mounts-after"; elif [ "$(read_file kind)" = rabbitmq ]; then echo "/var/lib/rabbitmq=claw_data;"; else echo "/data=claw_data;"; fi ;;
      *.Name*) echo "/claw-$SERVICE_NAME" ;;
      *Config.Env*) if [ -f "$w/recreated" ]; then env_lines "$(read_file target)"; else env_lines "$(read_file running)"; fi ;;
      *config-hash*) echo samehash ;;
      *Config.Hostname*) echo 0123456789ab ;;
      *Health*) read_file health || echo healthy ;;
      *State.Status*) echo running ;;
      *Networks*) echo "claw-network;" ;;
      *) if [ -f "$w/recreated" ]; then echo sha256:new; else echo sha256:old; fi ;;
    esac ;;
  image)
    case "$4" in
      *Config.Env*) env_lines "$(read_file target)" ;;
      *RepoDigests*) echo registry/store@sha256:old ;;
      *) echo sha256:new ;;
    esac ;;
  cp) if [ -n "\${FAKE_CP_FAIL:-}" ]; then exit 1; fi; cd "$w" && tar -cf - mnesia ;;
  volume) read_file volume-dir ;;
  run) cat >"$w/restored.tar" ;;
  exec)
    if [ -f "$w/silent" ] && [ ! -f "$w/recreated" ]; then exit 1; fi
    case "$*" in
      *"ALTER EXTENSION"*) echo altered >>"$w/altered" ;;
      *"FROM pg_database WHERE datallowconn"*) if [ -f "$w/recreated" ] && [ -f "$w/databases-after" ]; then cat "$w/databases-after"; else cat "$w/databases" 2>/dev/null || echo claw_app; fi ;;
      *pg_available_extensions\\ WHERE*) echo 0.7.4 ;;
      *"SELECT extversion FROM"*) read_file vector-installed ;;
      *"e.extversion, a.default_version"*) read_file vector ;;
      *"psql "*)
        case "$*" in
          *query_to_xml*) if [ -f "$w/recreated" ]; then read_file facts-after; else read_file facts; fi ;;
          *indisvalid*) read_file invalid || echo 0 ;;
          *collation*) echo ok ;;
        esac ;;
      *) if [ -f "$w/recreated" ]; then read_file facts-after; else read_file facts; fi ;;
    esac ;;
esac
exit 0
`;

const worlds = [];
after(() => {
  for (const dir of worlds) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const DEFAULTS = {
  'pg-chat': {
    kind: 'postgres',
    running: '16.3-1.pgdg120+1',
    target: '16.16-1.pgdg12+1',
    facts: 'public.docs\t100\n',
  },
  redis: {
    kind: 'redis',
    running: '7.4.0',
    target: '7.4.12',
    facts: 'keys\t5\nsave\t3600 1\nappendonly\tno\n',
  },
  rabbitmq: {
    kind: 'rabbitmq',
    running: '3.13.1',
    target: '3.13.7',
    facts: 'vhost /\t1\nqueue / jobs\t10\nuser claw\t1\n',
  },
  mongodb: {
    kind: 'mongo',
    running: '7.0.14',
    target: '7.0.50',
    facts: 'fcv\t7.0\ndocs claw_audit.events\t10\n',
  },
};

function makeWorld(
  service = 'pg-chat',
  { files = {}, backupAgeMinutes = 5, lastRunOk = true } = {},
) {
  const dir = mkdtempSync(`${tmpdir()}/claw-update-test-`).replaceAll('\\', '/');
  worlds.push(dir);
  const world = { ...DEFAULTS[service], ...files };
  world['facts-after'] ??= world.facts;
  mkdirSync(`${dir}/bin`);
  mkdirSync(`${dir}/backup`);
  mkdirSync(`${dir}/mnesia`);
  writeFileSync(`${dir}/mnesia/queues`, 'made up\n');
  writeFileSync(`${dir}/bin/docker`, FAKE_DOCKER, { mode: 0o755 });
  // "flock -n <fd>": 8 is the script's own lock, 7 the deploy's, 9 the backup's.
  writeFileSync(`${dir}/bin/flock`, '#!/usr/bin/env bash\n[ "$2" != "${FAKE_HELD_FD:-}" ]\n', {
    mode: 0o755,
  });
  mkdirSync(`${dir}/deploy`);
  writeFileSync(`${dir}/deploy/deploy.lock`, '');
  writeFileSync(`${dir}/backup/lock`, '');
  for (const [name, body] of Object.entries(world)) {
    writeFileSync(`${dir}/${name}`, body);
  }
  const stamp = Math.floor(Date.now() / 1000) - backupAgeMinutes * 60;
  writeFileSync(`${dir}/backup/last-success`, `${stamp}\n`);
  writeFileSync(`${dir}/backup/status.json`, `{"lastRunOk":${lastRunOk}}\n`);
  writeFileSync(
    `${dir}/backup/inventory`,
    'mongo:claw-mongodb:db:claw_audit\npostgres:claw-pg-chat:db:claw_app\nrabbitmq:claw-rabbitmq\nredis:claw-redis\n',
  );
  writeFileSync(`${dir}/server.env`, 'REDIS_PASSWORD=proof-only-value\n');
  writeFileSync(`${dir}/compose.yml`, 'services: {}\n');
  writeFileSync(
    `${dir}/backup.env`,
    [
      `CLAW_BACKUP_STATE_DIR='${dir}/backup'`,
      `CLAW_BACKUP_ENV_FILE='${dir}/server.env'`,
      `CLAW_UPDATE_STATE_DIR='${dir}/state'`,
      `CLAW_UPDATE_COMPOSE_FILE='${dir}/compose.yml'`,
      `CLAW_UPDATE_DEPLOY_STATE_DIR='${dir}/deploy'`,
      '',
    ].join('\n'),
  );
  return { dir, service };
}

function update(world, args = [], env = {}) {
  const result = spawnSync(
    bashBinary,
    [
      '-c',
      'bin="$(cygpath -u "$FAKE_WORLD/bin" 2>/dev/null || echo "$FAKE_WORLD/bin")"; export PATH="$bin:$PATH"; exec bash "$@"',
      'bash',
      SCRIPT,
      world.service,
      ...args,
    ],
    {
      encoding: 'utf8',
      timeout: 600_000,
      env: {
        ...process.env,
        FAKE_WORLD: world.dir,
        SERVICE_NAME: world.service,
        CLAW_BACKUP_CONF: `${world.dir}/backup.env`,
        ...env,
      },
    },
  );
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

const calls = (world) => readWorld(world.dir, 'docker.log').split('\n');
const CHANGING = /^(stop|tag|start|cp|run) | (up|pull) /u;
const changes = (world) => calls(world).filter((line) => CHANGING.test(line));

const verbs = (world) =>
  changes(world).map((line) =>
    line.startsWith('compose') ? line.match(/ (up|pull) /u)[1] : line.split(' ')[0],
  );

describe('update-datastore.sh', () => {
  test('a dry run is the default: it says what it would do and changes nothing', () => {
    const world = makeWorld();
    const result = update(world);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /backup: good/u);
    assert.match(result.output, /dry run/u);
    assert.deepEqual(changes(world), []);
  });

  test('one known store at a time; anything else is a usage error', () => {
    for (const args of [['redis'], ['--force']]) {
      const result = update(makeWorld(), args);
      assert.equal(result.status, 2, result.output);
    }
    for (const service of ['clamav', 'all', '']) {
      const result = update({ ...makeWorld(), service });
      assert.equal(result.status, 2, `${service}: ${result.output}`);
    }
  });

  test('--apply refuses without a fresh, good backup that holds this container', () => {
    const cases = [
      [makeWorld('pg-chat', { backupAgeMinutes: 500 }), /minutes old/u],
      [makeWorld('pg-chat', { lastRunOk: false }), /latest backup run failed/u],
      [makeWorld('redis'), /does not hold/u],
    ];
    writeFileSync(`${cases[2][0].dir}/backup/inventory`, 'postgres:claw-pg-chat:db:claw_app\n');
    for (const [world, message] of cases) {
      const result = update(world, ['--apply']);
      assert.equal(result.status, 3, result.output);
      assert.match(result.output, message);
      assert.deepEqual(changes(world), []);
    }
  });

  test('it refuses another line, an older version and another Debian for PostgreSQL', () => {
    const cases = [
      ['pg-chat', '17.1-1.pgdg12+1', /another line/u],
      ['pg-chat', '16.16-1.pgdg13+1', /Debian/u],
      ['pg-chat', '16.2-1.pgdg12+1', /older/u],
      ['redis', '8.0.1', /another line/u],
      ['rabbitmq', '4.1.0', /another line/u],
    ];
    for (const [service, target, message] of cases) {
      const world = makeWorld(service, { files: { target } });
      const result = update(world, ['--apply']);
      assert.equal(result.status, 3, result.output);
      assert.match(result.output, message);
      assert.ok(!calls(world).some((line) => line.startsWith('stop ')), result.output);
    }
  });

  test('Redis with no persistence is never restarted', () => {
    const world = makeWorld('redis', { files: { facts: 'keys\t5\nsave\t\nappendonly\tno\n' } });
    const result = update(world, ['--apply']);
    assert.equal(result.status, 3, result.output);
    assert.match(result.output, /persistence/u);
  });

  test('apply: keeps the old image, pulls, stops gracefully, recreates only that service', () => {
    const world = makeWorld();
    const result = update(world, ['--apply']);
    assert.equal(result.status, 0, result.output);
    assert.deepEqual(verbs(world), ['pull', 'tag', 'stop', 'up', 'start']);
    assert.match(
      readWorld(world.dir, 'docker.log'),
      /tag sha256:old claw-previous\/pg-chat:latest/u,
    );
    assert.match(readWorld(world.dir, 'docker.log'), /stop -t 120 claw-pg-chat/u);
    assert.match(
      readWorld(world.dir, 'docker.log'),
      /up --no-start --no-deps --pull never pg-chat/u,
    );
    assert.match(readWorld(world.dir, 'state/pg-chat.state'), /OLD_VERSION=16\.3-1\.pgdg120\+1/u);
    assert.match(result.output, /down for \d+ seconds/u);
    assert.match(result.output, /--rollback --apply/u);
    assert.doesNotMatch(result.output + readWorld(world.dir, 'docker.log'), /proof-only-value/u);
  });

  test('RabbitMQ keeps its host name, or the broker would start empty', () => {
    const world = makeWorld('rabbitmq');
    const result = update(world, ['--apply']);
    assert.equal(result.status, 0, result.output);
    assert.match(readWorld(world.dir, 'state/rabbitmq.override.yml'), /hostname: '0123456789ab'/u);
  });

  test('RabbitMQ data is copied while stopped, and --rollback puts it back before the old image starts', () => {
    const world = makeWorld('rabbitmq');
    assert.equal(update(world, ['--apply']).status, 0);
    assert.deepEqual(verbs(world), ['pull', 'tag', 'stop', 'cp', 'up', 'start']);

    rmSync(`${world.dir}/recreated`);
    writeFileSync(`${world.dir}/running`, '3.13.7');
    writeFileSync(`${world.dir}/target`, '3.13.1');
    writeFileSync(`${world.dir}/docker.log`, '');
    // The newer broker knows a flag the older one does not: going back compares with the facts from before the update.
    writeFileSync(`${world.dir}/facts-after`, DEFAULTS.rabbitmq.facts);
    writeFileSync(`${world.dir}/facts`, `${DEFAULTS.rabbitmq.facts}flag newer_flag\tenabled\n`);
    const back = update(world, ['--rollback', '--apply']);
    assert.equal(back.status, 0, back.output);
    assert.deepEqual(verbs(world), ['stop', 'cp', 'run', 'up', 'start']);
    assert.match(back.output, /added since then are lost/u);
  });

  test('RabbitMQ: on the server the rollback writes the volume folder and starts no unknown container', () => {
    const world = makeWorld('rabbitmq');
    assert.equal(update(world, ['--apply']).status, 0);
    rmSync(`${world.dir}/recreated`);
    writeFileSync(`${world.dir}/running`, '3.13.7');
    writeFileSync(`${world.dir}/target`, '3.13.1');
    writeFileSync(`${world.dir}/docker.log`, '');
    writeFileSync(`${world.dir}/facts-after`, DEFAULTS.rabbitmq.facts);
    const folder = `${world.dir}/volume-folder`;
    mkdirSync(folder);
    writeFileSync(`${folder}/newer-data`, 'x');
    writeFileSync(`${world.dir}/volume-dir`, folder);
    const back = update(world, ['--rollback', '--apply']);
    assert.equal(back.status, 0, back.output);
    assert.deepEqual(verbs(world), ['stop', 'cp', 'up', 'start']);
    assert.deepEqual(readdirSync(folder), ['mnesia']);
  });

  test('RabbitMQ: no rollback without the data copy; a failed copy starts the broker again unchanged', () => {
    const noCopy = makeWorld('rabbitmq', { files: { running: '3.13.7', target: '3.13.1' } });
    mkdirSync(`${noCopy.dir}/state`);
    writeFileSync(`${noCopy.dir}/state/rabbitmq.state`, 'OLD_VERSION=3.13.1\n');
    const refused = update(noCopy, ['--rollback', '--apply']);
    assert.equal(refused.status, 3, refused.output);
    assert.deepEqual(changes(noCopy), []);

    const broken = makeWorld('rabbitmq');
    const result = update(broken, ['--apply'], { FAKE_CP_FAIL: '1' });
    assert.equal(result.status, 1, result.output);
    assert.deepEqual(verbs(broken), ['pull', 'tag', 'stop', 'cp', 'start']);
  });

  test('a failed data check or health check stops and prints the way back', () => {
    const cases = [
      [makeWorld('pg-chat', { files: { 'facts-after': 'public.docs\t90\n' } }), /100 -> 90/u],
      [
        makeWorld('rabbitmq', { files: { 'facts-after': 'vhost /\t1\nuser claw\t1\n' } }),
        /gone after the update: queue \/ jobs/u,
      ],
      [
        makeWorld('mongodb', { files: { 'facts-after': 'fcv\t7.0\ndocs claw_audit.events\t0\n' } }),
        /10 -> 0/u,
      ],
      [makeWorld('pg-chat', { files: { health: 'unhealthy' } }), /not healthy/u],
    ];
    for (const [world, message] of cases) {
      const result = update(world, ['--apply', '--health-timeout', '2']);
      assert.equal(result.status, 1, result.output);
      assert.match(result.output, message);
      assert.match(result.output, /way back: .*--rollback --apply/u);
    }
  });

  test('--rollback recreates from the kept image; refused once the extension is newer than it', () => {
    const state = { 'state-seed': 'OLD_VERSION=16.3-1.pgdg120+1\nOLD_DIGEST=\nOLD_VECTOR=0.7.4\n' };
    const prepare = (installed) => {
      const world = makeWorld('pg-chat', {
        files: {
          ...state,
          running: '16.16-1.pgdg12+1',
          target: '16.3-1.pgdg120+1',
          'vector-installed': installed,
        },
      });
      mkdirSync(`${world.dir}/state`);
      writeFileSync(`${world.dir}/state/pg-chat.state`, state['state-seed']);
      return world;
    };
    const open = prepare('0.7.4');
    const back = update(open, ['--rollback', '--apply']);
    assert.equal(back.status, 0, back.output);
    assert.match(
      readWorld(open.dir, 'state/pg-chat.override.yml'),
      /image: claw-previous\/pg-chat:latest/u,
    );

    const closed = prepare('0.8.1');
    const refused = update(closed, ['--rollback', '--apply']);
    assert.equal(refused.status, 3, refused.output);
    assert.match(refused.output, /restore from the backup/u);
    assert.deepEqual(changes(closed), []);
  });

  test('--extensions is a dry run until --apply, and --apply needs the backup too', () => {
    const files = { vector: '0.7.4\t0.8.1\n' };
    const world = makeWorld('pg-chat', { files });
    const dry = update(world, ['--extensions']);
    assert.equal(dry.status, 0, dry.output);
    assert.match(dry.output, /0\.7\.4 -> 0\.8\.1/u);
    assert.equal(readWorld(world.dir, 'altered'), '');
    assert.equal(update(world, ['--extensions', '--apply']).status, 0);
    assert.equal(readWorld(world.dir, 'altered'), 'altered\n');

    const stale = makeWorld('pg-chat', { files, backupAgeMinutes: 500 });
    assert.equal(update(stale, ['--extensions', '--apply']).status, 3);
    assert.equal(readWorld(stale.dir, 'altered'), '');
  });

  test('a database name is data, never part of a command: an unexpected one stops the run', () => {
    // As a sed program this name ends the replacement, adds the flag that runs the line, and creates the marker.
    const hostile = ';cd $FAKE_WORLD;touch marker;#/e;#';
    for (const args of [['--apply'], ['--extensions', '--apply']]) {
      const world = makeWorld('pg-chat', { files: { databases: `claw_app\n${hostile}\n` } });
      const result = update(world, args);
      assert.equal(existsSync(`${world.dir}/marker`), false, 'the name was run as a command');
      assert.equal(existsSync('marker'), false);
      assert.notEqual(result.status, 0, result.output);
      assert.match(result.output, /unexpected database name/u);
      assert.ok(!verbs(world).some((v) => ['tag', 'stop', 'up'].includes(v)), result.output);
    }
  });

  test('a name that appears only after the update stops it too, with the way back', () => {
    const world = makeWorld('pg-chat', { files: { 'databases-after': 'claw_app\na b\n' } });
    const result = update(world, ['--apply']);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /unexpected database name/u);
    assert.match(result.output, /way back: /u);
  });

  test('a backup time in the future, or one that is not a number, is not a fresh backup', () => {
    for (const stamp of [`${Math.floor(Date.now() / 1000) + 86_400}`, '2026-12-24T10:00:00Z', '']) {
      const world = makeWorld();
      writeFileSync(`${world.dir}/backup/last-success`, `${stamp}\n`);
      const result = update(world, ['--apply']);
      assert.equal(result.status, 3, `${stamp}: ${result.output}`);
      assert.deepEqual(changes(world), []);
    }
  });

  test('a database made after the backup is not in it: refused', () => {
    const world = makeWorld('pg-chat', { files: { databases: 'claw_app\nclaw_new\n' } });
    const result = update(world, ['--apply']);
    assert.equal(result.status, 3, result.output);
    assert.match(result.output, /does not hold the database claw_new/u);
    assert.deepEqual(changes(world), []);
  });

  test('it never runs beside a deploy or a backup', () => {
    for (const [fd, message] of [
      ['7', /deploy/u],
      ['9', /backup/u],
      ['8', /another update/u],
    ]) {
      const world = makeWorld();
      const result = update(world, ['--apply'], { FAKE_HELD_FD: fd });
      assert.equal(result.status, 75, result.output);
      assert.match(result.output, message);
      assert.deepEqual(changes(world), []);
    }
    const world = makeWorld();
    mkdirSync(`${world.dir}/deploy/deploy.lock.d`);
    assert.equal(update(world, ['--apply']).status, 75);
  });

  test('a store that is already damaged is refused before it is touched', () => {
    const world = makeWorld('pg-chat', { files: { invalid: '1\n' } });
    const result = update(world, ['--apply']);
    assert.equal(result.status, 3, result.output);
    assert.match(result.output, /already/u);
    assert.ok(!verbs(world).includes('stop'), result.output);
  });

  test('when the new container cannot be made, the old one is started again', () => {
    const world = makeWorld();
    const result = update(world, ['--apply'], { FAKE_UP_FAIL: '1' });
    assert.equal(result.status, 1, result.output);
    assert.deepEqual(verbs(world), ['pull', 'tag', 'stop', 'up', 'start']);
    assert.match(result.output, /started again unchanged/u);
  });

  test('a container on another volume is never started, so no app writes into an empty store', () => {
    const world = makeWorld('pg-chat', { files: { 'mounts-after': '/data=claw_other;\n' } });
    const result = update(world, ['--apply']);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /same volume/u);
    assert.deepEqual(verbs(world), ['pull', 'tag', 'stop', 'up']);
  });

  test('a compose file that names another volume is refused while the store still runs', () => {
    for (const args of [['--apply'], ['--rollback', '--apply']]) {
      const world = makeWorld('pg-chat', { files: { 'declared-volume': 'claw_other' } });
      mkdirSync(`${world.dir}/state`);
      writeFileSync(`${world.dir}/state/pg-chat.state`, 'OLD_VERSION=16.3-1.pgdg120+1\n');
      const result = update(world, args);
      assert.equal(result.status, 3, result.output);
      assert.match(result.output, /claw_data/u);
      assert.ok(!verbs(world).some((verb) => ['stop', 'up'].includes(verb)), result.output);
      assert.doesNotMatch(result.output, /proof-only-value/u);
    }
  });

  test('a run that failed its checks is checked again next time, never called done', () => {
    const world = makeWorld('pg-chat', { files: { 'facts-after': 'public.docs\t90\n' } });
    assert.equal(update(world, ['--apply']).status, 1);
    writeFileSync(`${world.dir}/running`, DEFAULTS['pg-chat'].target);
    writeFileSync(`${world.dir}/docker.log`, '');
    const again = update(world, ['--apply']);
    assert.equal(again.status, 1, again.output);
    assert.match(again.output, /100 -> 90/u);
    assert.ok(!verbs(world).includes('stop'), again.output);

    writeFileSync(`${world.dir}/facts-after`, 'public.docs\t100\n');
    const good = update(world, ['--apply']);
    assert.equal(good.status, 0, good.output);
    assert.match(update(world, ['--apply']).output, /nothing to do/u);
  });

  test('going back from a store that does not answer succeeds when the old image answers', () => {
    const world = makeWorld('pg-chat', {
      files: { running: '16.16-1.pgdg12+1', target: '16.3-1.pgdg120+1', silent: '' },
    });
    mkdirSync(`${world.dir}/state`);
    writeFileSync(`${world.dir}/state/pg-chat.state`, 'OLD_VERSION=16.3-1.pgdg120+1\n');
    const result = update(world, ['--rollback', '--apply']);
    assert.equal(result.status, 0, result.output);
    assert.match(result.output, /cannot be compared/u);
  });

  test('RabbitMQ: an old copy is refused, and a second try never overwrites the newest data', () => {
    const world = makeWorld('rabbitmq', { files: { running: '3.13.7', target: '3.13.1' } });
    mkdirSync(`${world.dir}/state`);
    writeFileSync(`${world.dir}/state/rabbitmq.state`, 'OLD_VERSION=3.13.1\n');
    const copy = `${world.dir}/state/rabbitmq.data.tar`;
    writeFileSync(copy, 'made up copy\n');
    const old = new Date(Date.now() - 500 * 60_000);
    utimesSync(copy, old, old);
    const refused = update(world, ['--rollback', '--apply']);
    assert.equal(refused.status, 3, refused.output);
    assert.match(refused.output, /minutes old/u);
    assert.deepEqual(changes(world), []);

    const args = ['--rollback', '--apply', '--max-backup-age', '100000'];
    for (let run = 0; run < 2; run += 1) {
      const result = update(world, args, { FAKE_UP_FAIL: '1' });
      assert.equal(result.status, 1, result.output);
      assert.ok(!verbs(world).includes('start'), 'a broker with replaced data was started');
    }
    const kept = readdirSync(`${world.dir}/state`).filter((n) => n.includes('before-rollback'));
    assert.equal(kept.length, 2, kept.join(', '));
  });

  test('the script never prints the compose configuration, which holds every password', () => {
    const source = readFileSync(SCRIPT, 'utf8');
    for (const line of source.split('\n').filter((text) => /compose config /u.test(text))) {
      // The one full read goes straight into awk, which prints mount paths and volume names only.
      assert.match(line, /config --(images|hash)|config "\$SERVICE" \| awk |^#/u, line);
    }
    assert.match(
      readFileSync('docs/11-runbooks/runbook-database-recovery.md', 'utf8'),
      /update-datastore\.sh/u,
    );
  });
});
