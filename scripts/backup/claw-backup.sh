#!/usr/bin/env bash
# Encrypted backup of every database container (Postgres, MongoDB, Redis, RabbitMQ), the data volumes and the server
# .env. Every dump is compressed with zstd, encrypted with age (the server holds only the PUBLIC key) and streamed
# straight to Google Drive with rclone. NOTHING is kept on the server's disk.
#
#   claw-backup.sh [--kind daily|pre-release|post-release] [--release vX.Y.Z] [--timeout SECONDS]
#                  [--lock-wait MINUTES] [--accept-removed] [--no-prune]
#
#   --kind          daily (default, the nightly timer), pre-release (before a release: a backup of the OLD
#                   release) or post-release (after the healthy rollout: the NEW release).
#   --release       the release the run is named after. Default: the "version" in <repo>/package.json (the deployed
#                   checkout, the same field scripts/deploy-prod.sh calls DEPLOYMENT_VERSION). Required for
#                   pre-release and post-release when it cannot be read.
#   --timeout       give up after this many seconds in total, lock wait included (default: no limit). Exit 124.
#   --lock-wait     minutes to wait when another run holds the lock (default: 0 for daily, 30 for the release kinds).
#   --accept-removed  a database or volume that the last good backup had is gone on purpose.
#   --no-prune      delete no old run afterwards (use it for the backup taken before a restore).
#
# A run is stored on Drive as <UTC date-time>_<release>_<kind>, for example 2026-12-14T0230Z_v1.298.0_daily.
# Exit: 0 good, 1 failed or incomplete, 2 wrong arguments, 75 the lock was not obtained in time, 124 timed out,
#       143 stopped by a signal. Only 0 is a backup that can be relied on.
# Runbook: docs/11-runbooks/runbook-backups.md
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SELF="$SCRIPT_DIR/$(basename "${BASH_SOURCE[0]}")"
# shellcheck source=backup-lib.sh
. "$SCRIPT_DIR/backup-lib.sh"

usage_error() {
  log "ERROR: $*" >&2
  sed -n '2,22p' "$SELF" >&2
  exit 2
}

ORIG_ARGS=("$@")
ACCEPT_REMOVED=0
PRUNE=1
KIND=daily
RELEASE=""
TIMEOUT_SECONDS=0
LOCK_WAIT_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --accept-removed) ACCEPT_REMOVED=1; shift ;;
    --no-prune) PRUNE=0; shift ;;
    --kind) KIND="${2:-}"; shift 2 || usage_error "--kind needs a value" ;;
    --release) RELEASE="${2:-}"; shift 2 || usage_error "--release needs a value" ;;
    --timeout) TIMEOUT_SECONDS="${2:-}"; shift 2 || usage_error "--timeout needs a value" ;;
    --lock-wait) LOCK_WAIT_ARG="${2:-}"; shift 2 || usage_error "--lock-wait needs a value" ;;
    -h | --help) sed -n '2,22p' "$SELF"; exit 0 ;;
    *) usage_error "unknown argument: $1" ;;
  esac
done
case "$KIND" in daily | pre-release | post-release) ;; *) usage_error "--kind must be daily, pre-release or post-release" ;; esac
[[ "$TIMEOUT_SECONDS" =~ ^[0-9]+$ ]] || usage_error "--timeout must be a whole number of seconds"
[ -z "$LOCK_WAIT_ARG" ] || [[ "$LOCK_WAIT_ARG" =~ ^[0-9]+$ ]] || usage_error "--lock-wait must be a whole number of minutes"

load_config
if [ -n "$RELEASE" ]; then
  RELEASE="$(normalize_release "$RELEASE")" || usage_error "--release must look like v1.298.0"
else
  RELEASE="$(detect_release)"
  if [ -z "$RELEASE" ]; then
    [ "$KIND" = daily ] || usage_error "cannot read the release from $CLAW_BACKUP_REPO/package.json; pass --release vX.Y.Z"
    RELEASE=unknown
    log "WARNING: the release is unknown (no readable $CLAW_BACKUP_REPO/package.json); the run is named ..._unknown_daily"
  fi
fi
if [ -n "$LOCK_WAIT_ARG" ]; then
  LOCK_WAIT_MINUTES="$LOCK_WAIT_ARG"
elif [ "$KIND" = daily ]; then
  LOCK_WAIT_MINUTES=0
else
  LOCK_WAIT_MINUTES="$CLAW_BACKUP_LOCK_WAIT_MINUTES"
fi

# A run started by hand or by the deployer is not under the systemd unit, so it gets the unit's limits here: the
# lowest CPU and IO priority and a 1 GB memory cap (a transient scope), and the --timeout. Same exit code through.
if [ -z "${CLAW_BACKUP_WRAPPED:-}" ]; then
  export CLAW_BACKUP_WRAPPED=1
  wrapped=("${BASH:-bash}" "$SELF" "${ORIG_ARGS[@]}")
  if [ -z "${INVOCATION_ID:-}" ] && [ -z "${CLAW_BACKUP_NO_SCOPE:-}" ] && [ "$(id -u)" -eq 0 ] &&
    command -v systemd-run >/dev/null 2>&1 && command -v ionice >/dev/null 2>&1; then
    wrapped=(nice -n 19 ionice -c3 systemd-run --scope --quiet --collect
      -p MemoryMax=1G -p CPUWeight=20 -p IOWeight=20 "${wrapped[@]}")
  fi
  if [ "$TIMEOUT_SECONDS" -gt 0 ]; then
    wrapped=(timeout -k 30 "$TIMEOUT_SECONDS" "${wrapped[@]}")
  fi
  [ "${wrapped[0]}" = "${BASH:-bash}" ] || exec "${wrapped[@]}"
fi

mkdir -p "$CLAW_BACKUP_STATE_DIR"
exec 9>"$CLAW_BACKUP_STATE_DIR/lock"
if [ "$LOCK_WAIT_MINUTES" -gt 0 ]; then
  log "waiting up to $LOCK_WAIT_MINUTES minute(s) for the lock"
  flock -w $((LOCK_WAIT_MINUTES * 60)) 9 || {
    log "ERROR: another backup run still holds the lock after $LOCK_WAIT_MINUTES minute(s); nothing done" >&2
    exit 75
  }
elif ! flock -n 9; then
  log "another backup run holds the lock; nothing done"
  exit 75
fi

RUN_ID=""
RUN_KIND="$KIND"
ERRORS=()
TARGETS=()
STATUS_WRITTEN=0
TMP_DIR=""
declare -A COVERED=() STREAM_SHA=() STREAM_MD5_OF=() DB_KIND=()
UPLOADED=()

fail_target() {
  ERRORS+=("$1")
  log "ERROR: $1" >&2
}

json_string() { printf '%s' "$1" | tr '\n\t' '  ' | tr -d '"\\' | cut -c1-900; }

write_status() { # $1 = true|false, $2 = error text, $3 = bytes
  local now success_at="" tmp="$CLAW_BACKUP_STATE_DIR/status.json.tmp"
  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if [ -f "$CLAW_BACKUP_STATE_DIR/last-success" ]; then
    success_at="$(date -u -d "@$(cat "$CLAW_BACKUP_STATE_DIR/last-success")" +%Y-%m-%dT%H:%M:%SZ)"
  fi
  printf '{"lastRunAt":"%s","lastRunId":"%s","lastRunKind":"%s","lastRelease":"%s","lastRunOk":%s,"lastError":"%s","lastRunBytes":%s,"lastSuccessAt":"%s"}\n' \
    "$now" "$RUN_ID" "$RUN_KIND" "$RELEASE" "$1" "$(json_string "$2")" "${3:-0}" "$success_at" >"$tmp"
  chmod 0644 "$tmp"
  mv "$tmp" "$CLAW_BACKUP_STATE_DIR/status.json"
  STATUS_WRITTEN=1
}

on_exit() {
  local code=$?
  docker rm -f "claw-backup-helper-$$" >/dev/null 2>&1 || true
  [ -z "$TMP_DIR" ] || rm -rf "$TMP_DIR"
  if [ "$STATUS_WRITTEN" -eq 0 ] && [ "$code" -ne 0 ]; then
    write_status false "the run stopped early with exit code $code ${ERRORS[*]:-}" 0 || true
  fi
}
trap on_exit EXIT
trap 'exit 143' TERM INT

require_tools docker age zstd tar sha256sum md5sum df flock
[ -x "$CLAW_BACKUP_RCLONE_BIN" ] || die "rclone not found at $CLAW_BACKUP_RCLONE_BIN (run infra/backup/install-backup.sh)"
[ -f "$CLAW_BACKUP_RCLONE_CONF" ] || die "no rclone config at $CLAW_BACKUP_RCLONE_CONF"
[ -s "$CLAW_BACKUP_RECIPIENTS" ] || die "no age public key at $CLAW_BACKUP_RECIPIENTS"
if grep -q 'AGE-SECRET-KEY' "$CLAW_BACKUP_RECIPIENTS"; then
  die "$CLAW_BACKUP_RECIPIENTS holds a PRIVATE key. The server must only have the public key (age1...)."
fi

# Only a sanity floor: no backup is written to this disk, just a lock, a status file and two hash lines.
free_kb="$(df -Pk "$CLAW_BACKUP_STATE_DIR" | awk 'NR==2 {print $4}')"
if [ "$free_kb" -lt $((CLAW_BACKUP_MIN_FREE_MB * 1024)) ]; then
  die "only $((free_kb / 1024)) MB free under $CLAW_BACKUP_STATE_DIR; need $CLAW_BACKUP_MIN_FREE_MB MB. Nothing was backed up."
fi
rm -rf "${CLAW_BACKUP_STATE_DIR:?}"/tmp.* # left behind by a run that was killed; the lock is ours
TMP_DIR="$(mktemp -d "$CLAW_BACKUP_STATE_DIR/tmp.XXXXXX")"

HOST_ID="$(host_id)" || die "cannot read or create the host id $CLAW_BACKUP_HOST_ID_FILE (run infra/backup/install-backup.sh)"

# The folder name is the run's identity. A name that exists already is never reused (two runs would mix their files).
RUN_ID="$(make_run_id "$RELEASE" "$KIND")"
REMOTE_RUN="$CLAW_BACKUP_REMOTE/$RUN_ID"
rc mkdir "$CLAW_BACKUP_REMOTE" || die "cannot reach $CLAW_BACKUP_REMOTE (Google Drive access?); nothing was backed up"
existing="$(rc lsf --dirs-only "$CLAW_BACKUP_REMOTE")" || die "cannot list $CLAW_BACKUP_REMOTE; nothing was backed up"
if grep -qx "$RUN_ID/" <<<"$existing"; then
  die "a run named $RUN_ID already exists on $CLAW_BACKUP_REMOTE; wait a minute and run again"
fi
# First file of the run: who made it. Retention leaves alone every run without this server's marker.
printf '%s\n' "$HOST_ID" | rc rcat "$REMOTE_RUN/HOST-$HOST_ID" || die "cannot write to $REMOTE_RUN; nothing was backed up"
log "backup $RUN_ID started (kind $KIND, release $RELEASE)"

# $1 = target id, $2 = file name, the rest = the command that writes the plaintext to stdout. The file is
# dump | zstd | age, streamed to Drive: see stream_to_remote. A failed pipe re-runs the whole dump.
capture() {
  local target="$1" name="$2" attempt=1 container
  shift 2
  TARGETS+=("$target")
  IFS=: read -r _ container _ <<<"$target"
  while :; do
    if stream_to_remote "$REMOTE_RUN/$name" "$TMP_DIR" "$@"; then
      UPLOADED+=("$name")
      STREAM_SHA["$name"]="$STREAM_SHA256"
      STREAM_MD5_OF["$name"]="$STREAM_MD5"
      [ -z "$container" ] || COVERED["$container"]=1
      log "ok: $target (streamed to Drive as $name)"
      return 0
    fi
    [ "$attempt" -lt "$CLAW_BACKUP_CAPTURE_ATTEMPTS" ] || break
    attempt=$((attempt + 1))
    log "retrying $target (attempt $attempt)" >&2
  done
  fail_target "$target was NOT backed up (dump, compression, encryption or upload failed)"
}

backup_postgres() {
  local container="$1" databases db
  if ! databases="$(docker exec "$container" sh -c "$PG_LIST_SCRIPT" </dev/null)" || [ -z "$databases" ]; then
    TARGETS+=("postgres:$container")
    fail_target "postgres $container: could not list its databases; NOT backed up"
    return
  fi
  capture "postgres:$container:globals" "pg__${container}__globals.sql.zst.age" \
    docker exec "$container" sh -c "$PG_GLOBALS_SCRIPT"
  while IFS= read -r db; do
    if [[ ! "$db" =~ ^[A-Za-z0-9_.-]+$ ]]; then
      fail_target "postgres $container: database name '$db' has unsupported characters; NOT backed up"
      continue
    fi
    capture "postgres:$container:db:$db" "pg__${container}__db__${db}.dump.zst.age" \
      docker exec "$container" sh -c "$PG_DUMP_SCRIPT" sh "$db"
  done <<<"$databases"
}

backup_mongo() {
  local container="$1" databases db excluded
  read -r -a excluded <<<"$CLAW_BACKUP_MONGO_EXCLUDE_DBS"
  if ! databases="$(docker exec "$container" bash -c "$MONGO_LIST_SCRIPT" </dev/null | tr -d '\r')" || [ -z "$databases" ]; then
    TARGETS+=("mongo:$container")
    fail_target "mongo $container: could not list its databases; NOT backed up"
    return
  fi
  while IFS= read -r db; do
    # local and config are MongoDB's own internals (mongodump refuses local); every other database is backed up.
    case "$db" in local | config) continue ;; esac
    if [ "${#excluded[@]}" -gt 0 ] && in_list "$db" "${excluded[@]}"; then
      log "excluded by configuration: mongo:$container:$db"
      continue
    fi
    if [[ ! "$db" =~ ^[A-Za-z0-9_.-]+$ ]]; then
      fail_target "mongo $container: database name '$db' has unsupported characters; NOT backed up"
      continue
    fi
    capture "mongo:$container:db:$db" "mongo__${container}__db__${db}.archive.zst.age" \
      docker exec "$container" bash -c "$MONGO_TOOL_SCRIPT" bash mongodump \
      --quiet --archive --numParallelCollections=1 "--db=$db"
  done <<<"$databases"
}

backup_redis() {
  capture "redis:$1" "redis__${1}.rdb.zst.age" \
    docker exec "$1" sh -c "$REDIS_DUMP_SCRIPT" sh "$CLAW_BACKUP_REDIS_SAVE_WAIT_SECONDS"
}

backup_rabbitmq() {
  capture "rabbitmq:$1" "rabbitmq__${1}__definitions.json.zst.age" \
    docker exec "$1" sh -c "$RABBIT_DUMP_SCRIPT"
}

# tar exits 1 when a file changed while it was read, which is normal on a live volume; 2 is a real failure.
host_tar() {
  local code=0
  nice -n 19 tar -C "$1" --numeric-owner -cf - . || code=$?
  [ "$code" -le 1 ]
}

# On the server root reads the volume's folder directly: the security watchdog reports any unknown container as a
# threat, so a nightly helper container would email the owner every night. The helper is only for a machine where
# the folder is not reachable (Docker Desktop). Writes a plain tar; capture compresses it.
tar_volume() { # $1 = volume name, $2 = helper image (may be empty)
  local dir
  dir="$(docker volume inspect -f '{{.Mountpoint}}' "$1")" || return 1
  if [ -d "$dir" ]; then
    log "reading volume $1 from $dir" >&2
    host_tar "$dir"
    return
  fi
  [ -n "$2" ] || return 1
  log "reading volume $1 through a helper container" >&2
  docker run --rm --name "claw-backup-helper-$$" --network none --memory 256m --cpu-shares 128 --user 0 \
    -v "$1:/data:ro" --entrypoint sh "$2" -c \
    'nice -n 19 tar -C /data --numeric-owner -cf - .; code=$?; [ "$code" -le 1 ]'
}

# --------------------------------------------------------------------------- databases (discovered, never a fixed list)

read -r -a SKIP <<<"$CLAW_BACKUP_SKIP_CONTAINERS"
# Tells the security watchdog the long queries that follow are this backup (ADR-336). Best effort.
[ ! -f "$SCRIPT_DIR/../watchdog/announce-own-work.sh" ] || bash "$SCRIPT_DIR/../watchdog/announce-own-work.sh" database 30 || true

containers="$(list_containers)" || die "cannot list containers (is docker running?)"
declare -A KIND_COUNT=()
HELPER_IMAGE="${CLAW_BACKUP_HELPER_IMAGE:-}"

while IFS= read -r container; do
  [ -n "$container" ] || continue
  if ! kind="$(container_kind "$container")"; then
    fail_target "could not inspect container $container"
    continue
  fi
  [ "$kind" = other ] && continue
  if [ "${#SKIP[@]}" -gt 0 ] && in_list "$container" "${SKIP[@]}"; then
    log "excluded by configuration: $container"
    continue
  fi
  DB_KIND["$container"]="$kind"
  state="$(container_state "$container")"
  if [ "$state" != running ]; then
    TARGETS+=("$kind:$container")
    fail_target "$kind container $container is '$state', so its data was NOT backed up. Start it, or add it to CLAW_BACKUP_SKIP_CONTAINERS."
    continue
  fi
  KIND_COUNT["$kind"]=$((${KIND_COUNT[$kind]:-0} + 1))
  case "$kind" in
    postgres)
      [ -n "$HELPER_IMAGE" ] || HELPER_IMAGE="$(docker inspect -f '{{.Image}}' "$container")"
      backup_postgres "$container"
      ;;
    mongo) backup_mongo "$container" ;;
    redis) backup_redis "$container" ;;
    rabbitmq) backup_rabbitmq "$container" ;;
  esac
done <<<"$containers"

read -r -a REQUIRED <<<"$CLAW_BACKUP_REQUIRE_KINDS"
for kind in "${REQUIRED[@]}"; do
  [ "${KIND_COUNT[$kind]:-0}" -gt 0 ] || fail_target "no running $kind container was found"
done

# A running database container that produced no backup file can never be left out silently.
for container in "${!DB_KIND[@]}"; do
  if [ "$(container_state "$container")" = running ] && [ -z "${COVERED[$container]:-}" ]; then
    fail_target "coverage: ${DB_KIND[$container]} container $container is running but produced no backup file"
  fi
done

# --------------------------------------------------------------------------- volumes and .env

read -r -a VOLUME_KEYS <<<"$CLAW_BACKUP_VOLUMES"
for key in "${VOLUME_KEYS[@]}"; do
  volume="$(docker volume ls -q \
    --filter "label=com.docker.compose.project=$CLAW_BACKUP_COMPOSE_PROJECT" \
    --filter "label=com.docker.compose.volume=$key")"
  if [ -z "$volume" ] || [ "$(wc -l <<<"$volume")" -ne 1 ]; then
    TARGETS+=("volume:$key")
    fail_target "volume $key of compose project $CLAW_BACKUP_COMPOSE_PROJECT was not found exactly once; NOT backed up"
    continue
  fi
  capture "volume:$key" "volume__${key}.tar.zst.age" tar_volume "$volume" "$HELPER_IMAGE"
done

if [ -r "$CLAW_BACKUP_ENV_FILE" ]; then
  capture "env" "env.zst.age" cat "$CLAW_BACKUP_ENV_FILE"
else
  TARGETS+=("env")
  fail_target "cannot read $CLAW_BACKUP_ENV_FILE; NOT backed up (without it the encrypted data in the databases is lost)"
fi

# --------------------------------------------------------------------------- nothing may disappear silently

INVENTORY="$CLAW_BACKUP_STATE_DIR/inventory"
current="$(printf '%s\n' "${TARGETS[@]}" | LC_ALL=C sort -u)"
if [ -f "$INVENTORY" ] && [ "$ACCEPT_REMOVED" -eq 0 ]; then
  while IFS= read -r gone; do
    [ -n "$gone" ] || continue
    fail_target "$gone was in the last good backup and is gone now. If that is on purpose, run claw-backup.sh --accept-removed once."
  done < <(LC_ALL=C comm -23 "$INVENTORY" <(printf '%s\n' "$current"))
fi

# --------------------------------------------------------------------------- verify what Drive holds, then the manifest

[ "${#UPLOADED[@]}" -gt 0 ] || die "nothing was produced: ${ERRORS[*]:-}"

# Drive's own checksum and size of every file must match the bytes that were sent. A file that does not is deleted.
declare -A REMOTE_MD5=() REMOTE_SIZE=()
if listing="$(rc lsf --files-only --format hsp --hash md5 --separator ';' "$REMOTE_RUN")"; then
  while IFS=';' read -r md5 size path; do
    [ -n "$path" ] || continue
    REMOTE_MD5["$path"]="$md5"
    REMOTE_SIZE["$path"]="$size"
  done <<<"$listing"
else
  fail_target "cannot list $REMOTE_RUN to verify the upload"
fi

bytes=0
VERIFIED=()
for name in "${UPLOADED[@]}"; do
  if [ "${REMOTE_MD5[$name]:-}" = "${STREAM_MD5_OF[$name]}" ] && [ "${REMOTE_SIZE[$name]:-0}" -gt 0 ]; then
    VERIFIED+=("$name")
    bytes=$((bytes + ${REMOTE_SIZE[$name]}))
  else
    fail_target "$name: Google Drive does not hold the bytes that were sent (checksum or size differs); the file was removed"
    rc deletefile "$REMOTE_RUN/$name" </dev/null >/dev/null 2>&1 || true
  fi
done

# The manifest is the proof a run is whole: MANIFEST.sha256 only for a complete run, uploaded LAST. It lists the
# sha256 of the encrypted files, computed while they streamed. It is never a file on this disk.
manifest=MANIFEST.sha256
[ "${#ERRORS[@]}" -eq 0 ] || manifest=PARTIAL.sha256
manifest_text="# host $HOST_ID"$'\n' # sha256sum -c skips lines that start with #
while IFS= read -r name; do
  [ -n "$name" ] || continue
  manifest_text+="${STREAM_SHA[$name]}  $name"$'\n'
done < <(printf '%s\n' "${VERIFIED[@]}" | LC_ALL=C sort)

uploaded=0
if [ "${#VERIFIED[@]}" -gt 0 ] &&
  printf '%s' "$manifest_text" | rc rcat "$REMOTE_RUN/$manifest" &&
  [ "$(rc cat "$REMOTE_RUN/$manifest")" = "${manifest_text%$'\n'}" ]; then
  uploaded=1
  log "uploaded and verified: $REMOTE_RUN (${#VERIFIED[@]} files, $manifest)"
else
  fail_target "the manifest could not be stored on $CLAW_BACKUP_REMOTE; the run is incomplete"
fi

# --------------------------------------------------------------------------- retention

# Only runs that carry this server's marker are even looked at.
prune_remote() {
  local runs good id state
  runs="$(rc lsf -R --files-only --include "/*/HOST-$HOST_ID" "$CLAW_BACKUP_REMOTE")" || return 1
  good="$(rc lsf -R --files-only --include '/*/MANIFEST.sha256' "$CLAW_BACKUP_REMOTE")" || return 1
  while read -r id; do
    id="${id%/HOST-"$HOST_ID"}"
    [ -n "$id" ] || continue
    state=partial
    grep -qx "$id/MANIFEST.sha256" <<<"$good" && state=good
    echo "$id $state"
  done <<<"$runs" | retention_plan "$(date -u +%s)" | while read -r id; do
    # $id matched the run-id pattern inside retention_plan.
    rc purge "$CLAW_BACKUP_REMOTE/$id" </dev/null && log "pruned remote $id"
  done
}

if [ "${#ERRORS[@]}" -eq 0 ]; then
  date -u +%s >"$CLAW_BACKUP_STATE_DIR/last-success"
  chmod 0644 "$CLAW_BACKUP_STATE_DIR/last-success"
  printf '%s\n' "$current" >"$INVENTORY"
else
  log "run is NOT good; old backups are kept"
fi

# Old runs are deleted only after a complete run, so a broken backup never eats the history. They go to Drive's trash.
if [ "${#ERRORS[@]}" -eq 0 ] && [ "$uploaded" -eq 1 ] && [ "$PRUNE" -eq 1 ]; then
  prune_remote || log "WARNING: remote pruning failed"
fi

if [ "${#ERRORS[@]}" -eq 0 ]; then
  write_status true "" "$bytes"
  log "backup $RUN_ID GOOD: ${#VERIFIED[@]} files"
  exit 0
fi
write_status false "$(printf '%s; ' "${ERRORS[@]}")" "$bytes"
log "backup $RUN_ID FAILED with ${#ERRORS[@]} error(s)" >&2
exit 1
