// A fake world for scripts/backup: docker, rclone, age, zstd and flock as small shell scripts, so the real backup and
// restore scripts run end to end on any machine. "Encryption" and "compression" only prefix a marker (A: and Z:),
// which shows in which order the bytes went through them.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const gitBash = 'C:/Program Files/Git/bin/bash.exe';
export const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

const slashes = (path) => path.replaceAll('\\', '/');

const FAKE_AGE = `#!/usr/bin/env bash
if [ "$1" = -d ]; then
  file="\${!#}"
  if [ -n "\${FAKE_AGE_FAIL:-}" ] && [[ "$file" == *"$FAKE_AGE_FAIL"* ]]; then exit 1; fi
  if [ -n "\${FAKE_AGE_FAIL_SECOND:-}" ] && [[ "$file" == *"$FAKE_AGE_FAIL_SECOND"* ]]; then
    if [ -f "$FAKE_WORLD/decrypted-once" ]; then printf 'Z:half'; exit 1; fi
    touch "$FAKE_WORLD/decrypted-once"
  fi
  tail -c +3 "$file"
else
  printf 'A:'
  cat
fi
`;

const FAKE_ZSTD = `#!/usr/bin/env bash
case " $* " in *" -d "*) tail -c +3 ;; *) echo "$*" >>"$FAKE_WORLD/zstd.log"; printf 'Z:'; cat ;; esac
`;

const FAKE_FLOCK = `#!/usr/bin/env bash
echo "$*" >>"$FAKE_WORLD/flock.log"
[ -z "\${FAKE_FLOCK_HELD:-}" ]
`;

const FAKE_DOCKER = `#!/usr/bin/env bash
world="$FAKE_WORLD"
field() { awk -F'|' -v n="$1" -v f="$2" '$1 == n { print $f }' "$world/containers"; }
case "$1" in
  ps)
    case " $* " in
      *" volume="*) [ -n "\${FAKE_VOLUME_UNUSED:-}" ] || echo user-of-the-volume ;;
      *) cut -d'|' -f1 "$world/containers" ;;
    esac ;;
  inspect)
    format="$3" name="$4"
    case "$format" in
      *.Mounts*) echo /srv/data ;;
      *Config.Env*) field "$name" 3 | tr ';' '\\n' ;;
      *Config.Image*) field "$name" 2 ;;
      *State.Status*) field "$name" 4 ;;
      *) echo sha256:fake ;;
    esac ;;
  volume)
    case "$2" in
      ls) key="\${*: -1}"; key="\${key##*=}"; [ -d "$world/volumes/$key" ] && echo "claw_$key" ;;
      inspect) echo "$world/\${FAKE_VOLUME_DIR:-volumes}/\${5#claw_}" ;;
    esac ;;
  image) echo postgres:fake ;;
  stop | start | rm) echo "$*" >>"$world/docker.log" ;;
  cp)
    if [ "\${!#}" = - ]; then echo "$*" >>"$world/docker.log"; printf 'tar of %s' "$2"; exit 0; fi
    [ -z "\${FAKE_KILL_ON_CP:-}" ] || { kill -TERM "$PPID"; exit 1; }; echo "$*" >>"$world/docker.log"; mkdir -p "$world/restored"; cp "$2" "$world/restored/\${3%%:*}.rdb" ;;
  run) echo "$*" >>"$world/restore.log"; mkdir -p "$world/restored"; cat >"$world/restored/volume-$(date +%s%N)" ;;
  exec)
    shift
    if [ "$1" = -i ]; then
      shift
      echo "$*" >>"$world/restore.log"
      mkdir -p "$world/restored"
      cat >"$world/restored/$1-$(date +%s%N)"
      exit 0
    fi
    name="$1"
    args="$*"
    echo "$args" >>"$world/exec.log"
    [ -z "\${FAKE_EXEC_SLEEP:-}" ] || sleep "$FAKE_EXEC_SLEEP"
    if [ -n "\${FAKE_EXEC_FAIL:-}" ] && [ "$name" = "$FAKE_EXEC_FAIL" ]; then
      case "$args" in *FROM\\ pg_database* | *listDatabases*) ;; *) printf 'half a dump'; exit 1 ;; esac
    fi
    case "$args" in
      *"FROM pg_database"*) echo "claw_app" ;;
      *pg_dumpall*) printf 'globals of %s' "$name" ;;
      *pg_dump*) printf 'dump of %s %s' "$name" "\${@: -1}" ;;
      *listDatabases*) cat "$world/mongo-databases" ;;
      *mongodump*) printf 'mongo archive of %s' "\${@: -1}" ;;
      *BGSAVE*) printf 'REDIS rdb of %s' "$name" ;;
      *export_definitions*) printf '{"users":[]}' ;;
    esac ;;
esac
`;

// Just the rclone commands the scripts use, over a folder. "remote:path" is $FAKE_WORLD/remote/path.
const FAKE_RCLONE = `#!/usr/bin/env bash
root="$FAKE_WORLD/remote"
dirs_only=0 recursive=0 include="" format=""
args=()
while [ $# -gt 0 ]; do
  case "$1" in
    --config | --transfers | --checkers | --buffer-size | --drive-chunk-size | --retries | --retries-sleep | --low-level-retries | --hash | --separator) shift 2 ;;
    --include) include="$2"; shift 2 ;;
    --format) format="$2"; shift 2 ;;
    --dirs-only) dirs_only=1; shift ;;
    --files-only) shift ;;
    -R) recursive=1; shift ;;
    --*) shift ;;
    *) args+=("$1"); shift ;;
  esac
done
local_path() { printf '%s/%s' "$root" "\${1#*:}"; }
command="\${args[0]}"
target="$(local_path "\${args[1]}")"
echo "$command \${args[1]}" >>"$FAKE_WORLD/rclone.log"
case "$command" in
  mkdir) mkdir -p "$target" ;;
  rcat)
    mkdir -p "$(dirname "$target")"
    cat >"$target"
    if [ -n "\${FAKE_RCAT_FAIL:-}" ] && [[ "$target" == *"$FAKE_RCAT_FAIL"* ]]; then exit 1; fi
    if [ -n "\${FAKE_CORRUPT:-}" ] && [[ "$target" == *"$FAKE_CORRUPT"* ]]; then printf 'x' >>"$target"; fi
    ;;
  cat) cat "$target" ;;
  copy) mkdir -p "\${args[2]}"; cp "$target"/* "\${args[2]}/" ;;
  deletefile) rm -f "$target" ;;
  purge) rm -rf "$target" ;;
  lsf)
    [ -d "$target" ] || exit 3
    cd "$target" || exit 1
    if [ "$dirs_only" -eq 1 ]; then
      for d in */; do [ -d "$d" ] && echo "$d"; done
    elif [ "$recursive" -eq 1 ]; then
      for f in */"\${include##*/}"; do [ -f "$f" ] && echo "$f"; done
    else
      for f in *; do
        [ -f "$f" ] || continue
        if [ "$format" = hsp ]; then
          sum="$(md5sum <"$f")"
          printf '%s;%s;%s\\n' "\${sum%% *}" "$(($(wc -c <"$f")))" "$f"
        else
          echo "$f"
        fi
      done
    fi ;;
esac
exit 0
`;

export const HOST_ID = 'thishost00000000';

export const DEFAULT_CONTAINERS = [
  'claw-pg-chat|pgvector/pgvector:pg16|PG_MAJOR=16|running',
  // No PG_MAJOR: only the image name says this is Postgres.
  'claw-firecrawl-postgres|ghcr.io/firecrawl/nuq-postgres:latest|X=1|running',
  'claw-mongodb|mongo:7|MONGO_VERSION=7.0|running',
  'claw-redis|redis:7-alpine|REDIS_VERSION=7.4;REDIS_PASSWORD=proof-only|running',
  'claw-rabbitmq|rabbitmq:3-management-alpine|RABBITMQ_VERSION=3.13|running',
  // Sidecars and apps are not databases.
  'claw-redis-exporter|oliver006/redis_exporter:v1|X=1|running',
  'claw-nginx|nginx:1.27|X=1|running',
];

export function makeWorld({ containers = DEFAULT_CONTAINERS, mongoDatabases, config = '' } = {}) {
  const dir = slashes(mkdtempSync(join(tmpdir(), 'claw-backup-test-')));
  const bin = `${dir}/bin`;
  const fakes = { age: FAKE_AGE, zstd: FAKE_ZSTD, flock: FAKE_FLOCK, docker: FAKE_DOCKER };
  mkdirSync(bin);
  for (const [name, body] of Object.entries({ ...fakes, rclone: FAKE_RCLONE })) {
    writeFileSync(`${bin}/${name}`, body, { mode: 0o755 });
  }
  for (const key of ['file-storage-data', 'watchdog-archive-data']) {
    mkdirSync(`${dir}/volumes/${key}`, { recursive: true });
    writeFileSync(`${dir}/volumes/${key}/file.txt`, `content of ${key}`);
  }
  mkdirSync(`${dir}/remote`);
  mkdirSync(`${dir}/repo`);
  writeFileSync(`${dir}/repo/package.json`, '{\n  "name": "claw",\n  "version": "9.8.7"\n}\n');
  writeFileSync(`${dir}/containers`, `${containers.join('\n')}\n`);
  writeFileSync(
    `${dir}/mongo-databases`,
    `${(mongoDatabases ?? ['admin', 'claw_audit', 'claw_server_logs', 'claw_client_logs', 'config', 'local']).join('\n')}\n`,
  );
  writeFileSync(`${dir}/recipient.txt`, 'age1fake\n');
  writeFileSync(`${dir}/rclone.conf`, '[gdrive]\n');
  writeFileSync(`${dir}/server.env`, 'ENCRYPTION_KEY=proof-only-value\n');
  writeFileSync(`${dir}/host-id`, `${HOST_ID}\n`);
  writeFileSync(
    `${dir}/backup.env`,
    [
      `CLAW_BACKUP_STATE_DIR='${dir}/state'`,
      `CLAW_BACKUP_HOST_ID_FILE='${dir}/host-id'`,
      `CLAW_BACKUP_RECIPIENTS='${dir}/recipient.txt'`,
      `CLAW_BACKUP_RCLONE_BIN='${dir}/bin/rclone'`,
      `CLAW_BACKUP_RCLONE_CONF='${dir}/rclone.conf'`,
      `CLAW_BACKUP_ENV_FILE='${dir}/server.env'`,
      `CLAW_BACKUP_REPO='${dir}/repo'`,
      'CLAW_BACKUP_MIN_FREE_MB=1',
      config,
      '',
    ].join('\n'),
  );
  return dir;
}

/** Runs scripts/backup/<script> in the world, the fakes first on PATH. */
export function run(world, script, args = [], env = {}) {
  return spawnSync(
    bashBinary,
    [
      '-c',
      'bin="$(cygpath -u "$FAKE_WORLD/bin" 2>/dev/null || echo "$FAKE_WORLD/bin")"; export PATH="$bin:$PATH"; exec bash "$@"',
      'bash',
      `scripts/backup/${script}`,
      ...args,
    ],
    {
      encoding: 'utf8',
      // Only against a hang: starting the fakes one by one takes minutes on a busy Windows machine.
      timeout: 600_000,
      env: {
        ...process.env,
        FAKE_WORLD: world,
        CLAW_BACKUP_CONF: `${world}/backup.env`,
        CLAW_BACKUP_NO_SCOPE: '1',
        CLAW_BACKUP_WRAPPED: '',
        INVOCATION_ID: '',
        ...env,
      },
    },
  );
}

export const remoteRoot = (world) => `${world}/remote/ClawAI-Backups`;
export const remoteRuns = (world) =>
  existsSync(remoteRoot(world)) ? readdirSync(remoteRoot(world)).sort() : [];
export const readWorld = (world, path) =>
  existsSync(`${world}/${path}`) ? readFileSync(`${world}/${path}`, 'utf8') : '';

/** Every file below a folder, as paths relative to it. */
export function filesUnder(dir) {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => slashes(join(entry.parentPath, entry.name)).slice(slashes(dir).length + 1));
}
