#!/usr/bin/env bash
# Nightly encrypted backup: every Postgres database, both MongoDBs, the data volumes and the server .env, encrypted
# with age (the server holds only the PUBLIC key) and copied to Google Drive with rclone.
# Run by claw-backup.timer. By hand: sudo systemctl start claw-backup.service
#   --accept-removed   a database or volume that the last good backup had is gone on purpose.
# Exit: 0 good, 1 failed or incomplete, 75 another run holds the lock.
# Runbook: docs/11-runbooks/runbook-backups.md
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=backup-lib.sh
. "$SCRIPT_DIR/backup-lib.sh"

ACCEPT_REMOVED=0
case "${1:-}" in
  --accept-removed) ACCEPT_REMOVED=1 ;;
  "") ;;
  *) die "unknown argument: $1" ;;
esac

load_config
mkdir -p "$CLAW_BACKUP_DIR/runs" "$CLAW_BACKUP_STATE_DIR"

exec 9>"$CLAW_BACKUP_STATE_DIR/lock"
if ! flock -n 9; then
  log "another backup run holds the lock; nothing done"
  exit 75
fi

RUN_ID="$(date -u +%Y%m%dT%H%M%SZ)"
RUN_DIR="$CLAW_BACKUP_DIR/runs/$RUN_ID"
ERRORS=()
TARGETS=()
STATUS_WRITTEN=0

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
  printf '{"lastRunAt":"%s","lastRunId":"%s","lastRunOk":%s,"lastError":"%s","lastRunBytes":%s,"lastSuccessAt":"%s"}\n' \
    "$now" "$RUN_ID" "$1" "$(json_string "$2")" "${3:-0}" "$success_at" >"$tmp"
  chmod 0644 "$tmp"
  mv "$tmp" "$CLAW_BACKUP_STATE_DIR/status.json"
  STATUS_WRITTEN=1
}

on_exit() {
  local code=$?
  docker rm -f "claw-backup-helper-$$" >/dev/null 2>&1 || true
  if [ "$STATUS_WRITTEN" -eq 0 ] && [ "$code" -ne 0 ]; then
    write_status false "the run stopped early with exit code $code ${ERRORS[*]:-}" 0 || true
  fi
}
trap on_exit EXIT
trap 'exit 143' TERM INT

require_tools docker age tar gzip sha256sum df flock
[ -x "$CLAW_BACKUP_RCLONE_BIN" ] || die "rclone not found at $CLAW_BACKUP_RCLONE_BIN (run infra/backup/install-backup.sh)"
[ -f "$CLAW_BACKUP_RCLONE_CONF" ] || die "no rclone config at $CLAW_BACKUP_RCLONE_CONF"
[ -s "$CLAW_BACKUP_RECIPIENTS" ] || die "no age public key at $CLAW_BACKUP_RECIPIENTS"
if grep -q 'AGE-SECRET-KEY' "$CLAW_BACKUP_RECIPIENTS"; then
  die "$CLAW_BACKUP_RECIPIENTS holds a PRIVATE key. The server must only have the public key (age1...)."
fi

free_kb="$(df -Pk "$CLAW_BACKUP_DIR" | awk 'NR==2 {print $4}')"
if [ "$free_kb" -lt $((CLAW_BACKUP_MIN_FREE_GB * 1024 * 1024)) ]; then
  die "only $((free_kb / 1024 / 1024)) GB free under $CLAW_BACKUP_DIR; need $CLAW_BACKUP_MIN_FREE_GB GB. Nothing was backed up."
fi

mkdir -p "$RUN_DIR"
log "backup $RUN_ID started"

# Reads plaintext on stdin and writes only ciphertext to disk.
encrypt_to() { age -R "$CLAW_BACKUP_RECIPIENTS" -o "$1"; }

# $1 = target id, $2 = file name, the rest = the command that writes the plaintext to stdout.
capture() {
  local target="$1" file="$RUN_DIR/$2"
  shift 2
  TARGETS+=("$target")
  if "$@" </dev/null | encrypt_to "$file"; then
    log "ok: $target ($(stat -c %s "$file") bytes encrypted)"
  else
    rm -f "$file"
    fail_target "$target was NOT backed up (dump or encryption failed)"
  fi
}

backup_postgres() {
  local container="$1" databases db
  if ! databases="$(docker exec "$container" sh -c "$PG_LIST_SCRIPT" </dev/null)" || [ -z "$databases" ]; then
    TARGETS+=("postgres:$container")
    fail_target "postgres $container: could not list its databases; NOT backed up"
    return
  fi
  capture "postgres:$container:globals" "pg__${container}__globals.sql.age" \
    docker exec "$container" sh -c "$PG_GLOBALS_SCRIPT"
  while IFS= read -r db; do
    if [[ ! "$db" =~ ^[A-Za-z0-9_.-]+$ ]]; then
      fail_target "postgres $container: database name '$db' has unsupported characters; NOT backed up"
      continue
    fi
    capture "postgres:$container:db:$db" "pg__${container}__db__${db}.dump.age" \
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
    case "$db" in local | config) continue ;; esac
    if in_list "$db" "${excluded[@]}"; then
      log "excluded by configuration (operational logs): mongo:$container:$db"
      continue
    fi
    if [[ ! "$db" =~ ^[A-Za-z0-9_.-]+$ ]]; then
      fail_target "mongo $container: database name '$db' has unsupported characters; NOT backed up"
      continue
    fi
    capture "mongo:$container:db:$db" "mongo__${container}__db__${db}.archive.gz.age" \
      docker exec "$container" bash -c "$MONGO_TOOL_SCRIPT" bash mongodump \
      --quiet --archive --gzip --numParallelCollections=1 "--db=$db"
  done <<<"$databases"
}

# tar exits 1 when a file changed while it was read, which is normal on a live volume; 2 is a real failure.
host_tar() {
  local code=0
  nice -n 19 tar -C "$1" --numeric-owner -cf - . || code=$?
  [ "$code" -le 1 ]
}

# On the server root reads the volume's folder directly: the security watchdog reports any unknown container as a
# threat, so a nightly helper container would email the owner every night. The helper is only for a machine where
# the folder is not reachable (Docker Desktop).
tar_volume() { # $1 = volume name, $2 = helper image (may be empty)
  local dir
  dir="$(docker volume inspect -f '{{.Mountpoint}}' "$1")" || return 1
  if [ -d "$dir" ]; then
    log "reading volume $1 from $dir" >&2
    host_tar "$dir" | nice -n 19 gzip -1
    return
  fi
  [ -n "$2" ] || return 1
  log "reading volume $1 through a helper container" >&2
  docker run --rm --name "claw-backup-helper-$$" --network none --memory 256m --cpu-shares 128 --user 0 \
    -v "$1:/data:ro" --entrypoint sh "$2" -c \
    'nice -n 19 tar -C /data --numeric-owner -cf - .; code=$?; [ "$code" -le 1 ]' | nice -n 19 gzip -1
}

# --------------------------------------------------------------------------- databases (discovered, never a fixed list)

read -r -a SKIP <<<"$CLAW_BACKUP_SKIP_CONTAINERS"
containers="$(list_containers)" || die "cannot list containers (is docker running?)"
postgres_count=0
mongo_count=0
HELPER_IMAGE="${CLAW_BACKUP_HELPER_IMAGE:-}"

while IFS= read -r container; do
  [ -n "$container" ] || continue
  if ! kind="$(container_kind "$container")"; then
    fail_target "could not inspect container $container"
    continue
  fi
  [ "$kind" = other ] && continue
  if in_list "$container" "${SKIP[@]}"; then
    log "excluded by configuration: $container"
    continue
  fi
  state="$(container_state "$container")"
  if [ "$state" != running ]; then
    TARGETS+=("$kind:$container")
    fail_target "$kind container $container is '$state', so its data was NOT backed up. Start it, or add it to CLAW_BACKUP_SKIP_CONTAINERS."
    continue
  fi
  if [ "$kind" = postgres ]; then
    postgres_count=$((postgres_count + 1))
    [ -n "$HELPER_IMAGE" ] || HELPER_IMAGE="$(docker inspect -f '{{.Image}}' "$container")"
    backup_postgres "$container"
  else
    mongo_count=$((mongo_count + 1))
    backup_mongo "$container"
  fi
done <<<"$containers"

[ "$postgres_count" -gt 0 ] || fail_target "no running Postgres container was found"
[ "$mongo_count" -gt 0 ] || fail_target "no running MongoDB container was found"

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
  capture "volume:$key" "volume__${key}.tar.gz.age" tar_volume "$volume" "$HELPER_IMAGE"
done

if [ -r "$CLAW_BACKUP_ENV_FILE" ]; then
  capture "env" "env.age" cat "$CLAW_BACKUP_ENV_FILE"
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

# --------------------------------------------------------------------------- upload

shopt -s nullglob
artifacts=("$RUN_DIR"/*.age)
shopt -u nullglob
[ "${#artifacts[@]}" -gt 0 ] || die "nothing was produced: ${ERRORS[*]:-}"

# The manifest is the proof a run is whole: MANIFEST.sha256 only for a complete run, uploaded LAST.
manifest=MANIFEST.sha256
[ "${#ERRORS[@]}" -eq 0 ] || manifest=PARTIAL.sha256
(cd "$RUN_DIR" && sha256sum -- *.age >"$manifest")
bytes="$(du -cb "${artifacts[@]}" | awk 'END {print $1}')"

remote_run="$CLAW_BACKUP_REMOTE/$RUN_ID"
uploaded=0
if rc copy "$RUN_DIR" "$remote_run" --include '*.age' &&
  rc check "$RUN_DIR" "$remote_run" --include '*.age' --one-way &&
  rc copyto "$RUN_DIR/$manifest" "$remote_run/$manifest"; then
  uploaded=1
  log "uploaded and verified: $remote_run ($bytes bytes)"
else
  fail_target "upload to $CLAW_BACKUP_REMOTE failed; the encrypted copy is only on this server ($RUN_DIR)"
fi

# --------------------------------------------------------------------------- retention

prune_local() {
  local id state
  for dir in "$CLAW_BACKUP_DIR"/runs/*/; do
    [ -d "$dir" ] || continue
    id="$(basename "$dir")"
    state=partial
    [ -f "$dir/MANIFEST.sha256" ] && state=good
    echo "$id $state"
  done | retention_plan "$(date -u +%s)" | while read -r id; do
    # $id matched the run-id pattern inside retention_plan.
    rm -rf -- "${CLAW_BACKUP_DIR:?}/runs/$id"
    log "pruned local $id"
  done
}

prune_remote() {
  local runs good id state
  runs="$(rc lsf --dirs-only "$CLAW_BACKUP_REMOTE")" || return 1
  good="$(rc lsf -R --files-only --include '/*/MANIFEST.sha256' "$CLAW_BACKUP_REMOTE")" || return 1
  while read -r id; do
    id="${id%/}"
    [ -n "$id" ] || continue
    state=partial
    grep -qx "$id/MANIFEST.sha256" <<<"$good" && state=good
    echo "$id $state"
  done <<<"$runs" | retention_plan "$(date -u +%s)" | while read -r id; do
    rc purge "$CLAW_BACKUP_REMOTE/$id" </dev/null && log "pruned remote $id"
  done
}

if [ "${#ERRORS[@]}" -eq 0 ]; then
  date -u +%s >"$CLAW_BACKUP_STATE_DIR/last-success"
  chmod 0644 "$CLAW_BACKUP_STATE_DIR/last-success"
  printf '%s\n' "$current" >"$INVENTORY"
else
  # An upload that failed after a whole local dump: that run is good locally, so the next prune keeps it.
  log "run is NOT good; old backups are kept"
fi

# Old runs are deleted only after a good run, so a broken backup never eats the history.
if [ "${#ERRORS[@]}" -eq 0 ] && [ "$uploaded" -eq 1 ]; then
  prune_local || log "WARNING: local pruning failed"
  prune_remote || log "WARNING: remote pruning failed"
fi

if [ "${#ERRORS[@]}" -eq 0 ]; then
  write_status true "" "$bytes"
  log "backup $RUN_ID GOOD: ${#artifacts[@]} files, $bytes bytes"
  exit 0
fi
write_status false "$(printf '%s; ' "${ERRORS[@]}")" "$bytes"
log "backup $RUN_ID FAILED with ${#ERRORS[@]} error(s)" >&2
exit 1
