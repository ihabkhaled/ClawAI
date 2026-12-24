#!/usr/bin/env bash
# Restore from a backup made by claw-backup.sh. The age PRIVATE key is needed and is not on the server.
# Every file is age(zstd(dump)). A run is named <UTC date-time>_<release>_<daily|pre-release|post-release>.
#
#   claw-restore.sh list                                   the runs on Google Drive
#   claw-restore.sh fetch <run|latest|latest:KIND> <dir>   download one run into an EMPTY folder, verify checksums
#   claw-restore.sh verify <dir> --identity KEY            checksums + every file decrypts (changes nothing)
#   claw-restore.sh restore <dir> --identity KEY (--prefix P | --overwrite-live)
#        [--confirm-overwrite NAME]... [--only GLOB] [--env-out FILE] [--allow-partial]
#
# SAFE BY DEFAULT: restore writes into nothing until each target is named. Without --confirm-overwrite it only prints
# what it would overwrite (exit 3).
#
# --prefix P                 targets are containers P<original name> and volumes P<key> (throwaway: do this first)
# --overwrite-live           targets are the containers and volumes with the original names
# --confirm-overwrite NAME   allow writing into exactly this container or volume (repeat it per target)
# --only GLOB                only files whose name matches, for example 'pg__claw-pg-chat__*'
# --env-out FILE             also write the decrypted server .env to FILE (never overwrites an existing file)
#
# Only files the run's manifest lists are used. Before anything is written, every file about to be used is decrypted
# and decompressed from end to end. The target database containers must already be running. Stop the application
# services first. A Redis container is stopped, given the saved RDB file and started again.
# Exit: 0 everything selected was restored, 1 something failed, 2 wrong usage, 3 a target was not confirmed.
# Runbook: docs/11-runbooks/runbook-backups.md
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=backup-lib.sh
. "$SCRIPT_DIR/backup-lib.sh"
load_config

# Plaintext this script creates, and a container it stopped: both are undone however the script ends.
SCRATCH="" ENV_PARTIAL="" STOPPED=""
on_exit() {
  [ -z "$SCRATCH" ] || rm -rf "$SCRATCH"
  [ -z "$ENV_PARTIAL" ] || rm -f "$ENV_PARTIAL"
  [ -z "$STOPPED" ] || docker start "$STOPPED" >/dev/null 2>&1 || true
}
trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

usage() { sed -n '2,24p' "$0" >&2; exit 2; }

MANIFEST_FILE=""
verify_checksums() { # $1 = dir, $2 = allow partial (0|1); sets MANIFEST_FILE
  local manifest="$1/MANIFEST.sha256"
  if [ ! -f "$manifest" ]; then
    [ "$2" -eq 1 ] && [ -f "$1/PARTIAL.sha256" ] ||
      die "no MANIFEST.sha256 in $1: this run is incomplete (use --allow-partial to restore what there is)"
    manifest="$1/PARTIAL.sha256"
  fi
  (cd "$1" && sha256sum --quiet -c "$(basename "$manifest")") || die "checksum mismatch in $1"
  MANIFEST_FILE="$manifest"
  log "checksums OK: $1"
}

cmd="${1:-}"
[ -n "$cmd" ] || usage
shift

case "$cmd" in
  list)
    rc lsf --dirs-only "$CLAW_BACKUP_REMOTE" | sed 's,/$,,' | sort
    exit 0
    ;;
  fetch)
    [ $# -eq 2 ] || usage
    run="$1"
    dir="$2"
    if [ "$run" = latest ] || [[ "$run" == latest:* ]]; then
      kind=""
      [ "$run" = latest ] || kind="${run#latest:}"
      case "$kind" in "" | daily | pre-release | post-release) ;; *) die "unknown kind: $kind" ;; esac
      # Run names start with the UTC date-time, so sorting them is sorting by time.
      run="$(rc lsf -R --files-only --include '/*/MANIFEST.sha256' "$CLAW_BACKUP_REMOTE" |
        sed 's,/MANIFEST.sha256$,,' | { [ -z "$kind" ] && cat || grep -- "_$kind\$"; } | sort | tail -n 1)" || true
      [ -n "$run" ] || die "no complete ${kind:+$kind }backup found on $CLAW_BACKUP_REMOTE"
    fi
    # A file left over from another run would sit next to this one's: an empty folder only.
    if [ -e "$dir" ]; then
      [ -d "$dir" ] && [ -z "$(ls -A "$dir")" ] || die "$dir is not an empty folder; fetch into a new one"
    fi
    mkdir -p "$dir"
    log "downloading $run"
    rc copy "$CLAW_BACKUP_REMOTE/$run" "$dir"
    verify_checksums "$dir" 1
    exit 0
    ;;
  verify | restore) ;;
  *) usage ;;
esac

[ $# -ge 1 ] || usage
DIR="$1"
shift
IDENTITY="" PREFIX="" LIVE=0 ONLY="*" ENV_OUT="" PARTIAL=0
CONFIRMED=()
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="${2:?}"; shift 2 ;;
    --prefix) PREFIX="${2:?}"; shift 2 ;;
    --overwrite-live) LIVE=1; shift ;;
    --confirm-overwrite) CONFIRMED+=("${2:?}"); shift 2 ;;
    --only) ONLY="${2:?}"; shift 2 ;;
    --env-out) ENV_OUT="${2:?}"; shift 2 ;;
    --allow-partial) PARTIAL=1; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done
require_tools age zstd sha256sum
[ -f "$IDENTITY" ] || die "--identity must point at the age private key file"
[ -d "$DIR" ] || die "no such directory: $DIR"
verify_checksums "$DIR" "$PARTIAL"

# Decrypt, then decompress: the plaintext the dump tool wrote.
decrypt() { age -d -i "$IDENTITY" "$1" | zstd -q -d -c; }

# The files of a run are what its manifest lists, never whatever lies in the folder: a cut off leftover can still
# decrypt, and would be restored as if it were whole.
LISTED=()
while read -r sum name; do
  case "$sum" in "#"* | "") continue ;; esac
  name="${name#\*}"
  [[ "$name" =~ ^[A-Za-z0-9_.-]+\.age$ ]] || die "the manifest lists an unexpected name: $name"
  LISTED+=("$name")
done <"$MANIFEST_FILE"
[ "${#LISTED[@]}" -gt 0 ] || die "the manifest lists no files"

shopt -s nullglob
for file in "$DIR"/*.age; do
  in_list "$(basename "$file")" "${LISTED[@]}" || log "ignored, not in the manifest: $(basename "$file")"
done
shopt -u nullglob
files=()
for name in "${LISTED[@]}"; do
  # shellcheck disable=SC2053  # ONLY is a glob on purpose
  [[ "$name" == $ONLY ]] && files+=("$DIR/$name")
done
[ "${#files[@]}" -gt 0 ] || die "no file matches $ONLY"

if [ "$cmd" = verify ]; then
  for file in "${files[@]}"; do
    decrypt "$file" >/dev/null || die "cannot decrypt $(basename "$file")"
    log "decrypts: $(basename "$file")"
  done
  exit 0
fi

require_tools docker
if { [ -n "$PREFIX" ] && [ "$LIVE" -eq 1 ]; } || { [ -z "$PREFIX" ] && [ "$LIVE" -eq 0 ]; }; then
  die "choose exactly one of --prefix P (rehearsal) or --overwrite-live"
fi

HELPER_IMAGE="${CLAW_BACKUP_HELPER_IMAGE:-}"
restored=0
FAILED=()

# One item that cannot be restored must not stop the others: it is reported at the end, and the exit code is 1.
attempt() { # $1 = file name, the rest = function and arguments
  local name="$1"
  shift
  if "$@"; then
    restored=$((restored + 1))
  else
    log "ERROR: could not restore $name" >&2
    FAILED+=("$name")
  fi
}

target_running() {
  [ "$(container_state "$1")" = running ] && return 0
  log "ERROR: target container $1 is not running; start it first" >&2
  return 1
}

restore_globals() { # $1 = file, $2 = container
  target_running "$2" || return 1
  log "restoring roles into $2 (\"already exists\" messages are expected)"
  # shellcheck disable=SC2016
  decrypt "$1" | docker exec -i "$2" sh -c 'psql -q -U "${POSTGRES_USER:-postgres}" -d template1 -f -' >/dev/null
}

restore_postgres() { # $1 = file, $2 = container, $3 = database
  target_running "$2" || return 1
  log "restoring postgres database $3 into $2"
  # shellcheck disable=SC2016
  docker exec "$2" sh -c 'dropdb -U "${POSTGRES_USER:-postgres}" --maintenance-db=template1 --if-exists --force "$1"' sh "$3" </dev/null ||
    return 1
  # shellcheck disable=SC2016
  decrypt "$1" | docker exec -i "$2" sh -c 'pg_restore -U "${POSTGRES_USER:-postgres}" -d template1 --create --exit-on-error'
}

restore_mongo() { # $1 = file, $2 = container, $3 = database
  target_running "$2" || return 1
  log "restoring mongo database $3 into $2"
  # --archive without --gzip: the backup is a plain archive, zstd -d has already unpacked it on the host.
  # admin holds the users: dropping it would remove the account doing the restore, so it is only added to.
  local drop=(--drop)
  [ "$3" = admin ] && drop=()
  decrypt "$1" | docker exec -i "$2" bash -c "$MONGO_TOOL_SCRIPT" bash mongorestore \
    --quiet --archive "${drop[@]}"
}

# Redis loads its RDB file when it starts. It is stopped first (so its own shutdown save happens before the copy),
# given the file, and started again.
restore_redis() { # $1 = file, $2 = container
  local dir
  [ "$(container_state "$2")" != missing ] || { log "ERROR: target container $2 does not exist" >&2; return 1; }
  log "restoring the redis data of $2 (the container restarts)"
  dir="$(mktemp -d)" || return 1
  SCRATCH="$dir"
  if decrypt "$1" >"$dir/dump.rdb" && chmod 0644 "$dir/dump.rdb" && STOPPED="$2" &&
    docker stop "$2" >/dev/null && docker cp "$dir/dump.rdb" "$2:/data/dump.rdb" && docker start "$2" >/dev/null; then
    rm -rf "$dir"
    SCRATCH="" STOPPED=""
    return 0
  fi
  rm -rf "$dir"
  docker start "$2" >/dev/null 2>&1 || true
  SCRATCH="" STOPPED=""
  return 1
}

restore_rabbitmq() { # $1 = file, $2 = container
  target_running "$2" || return 1
  log "importing the rabbitmq definitions into $2 (queued messages are not part of a backup)"
  decrypt "$1" | docker exec -i "$2" sh -c "$RABBIT_IMPORT_SCRIPT"
}

# The volume a key restores into: the rehearsal name, the compose volume that exists, or the name compose would use.
volume_target() { # $1 = volume key
  local volume
  if [ -n "$PREFIX" ]; then
    echo "$PREFIX$1"
    return
  fi
  volume="$(docker volume ls -q \
    --filter "label=com.docker.compose.project=$CLAW_BACKUP_COMPOSE_PROJECT" \
    --filter "label=com.docker.compose.volume=$1" | head -n 1)"
  echo "${volume:-${CLAW_BACKUP_COMPOSE_PROJECT}_$1}"
}

restore_volume() { # $1 = file, $2 = volume, $3 = volume key
  if [ -z "$PREFIX" ] && ! docker volume inspect "$2" >/dev/null 2>&1; then
    # A new server: create it with the labels compose expects, so the stack adopts it.
    docker volume create --label "com.docker.compose.project=$CLAW_BACKUP_COMPOSE_PROJECT" \
      --label "com.docker.compose.volume=$3" "$2" >/dev/null || return 1
  fi
  if [ -z "$HELPER_IMAGE" ]; then
    HELPER_IMAGE="$(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^(pgvector/pgvector|postgres):' | head -n 1)"
    [ -n "$HELPER_IMAGE" ] || HELPER_IMAGE=pgvector/pgvector:pg16-bookworm
  fi
  log "restoring files into volume $2"
  decrypt "$1" | docker run --rm -i --network none --user 0 -v "$2:/data" --entrypoint tar "$HELPER_IMAGE" \
    -C /data --numeric-owner -xpf -
}

# --------------------------------------------------------------------------- the plan: what each file would overwrite

PLAN_FUNCTION=() PLAN_FILE=() PLAN_TARGET=() PLAN_DATABASE=() PLAN_WHAT=()
plan() { # $1 = function, $2 = file, $3 = target container or volume, $4 = database or key, $5 = what it overwrites
  PLAN_FUNCTION+=("$1")
  PLAN_FILE+=("$2")
  PLAN_TARGET+=("$3")
  PLAN_DATABASE+=("$4")
  PLAN_WHAT+=("$5")
}

# Roles first: a database cannot be created for an owner that does not exist yet.
for file in "${files[@]}"; do
  name="$(basename "$file")"
  [[ "$name" =~ ^pg__(.+)__globals\.sql\.zst\.age$ ]] || continue
  target="$PREFIX${BASH_REMATCH[1]}"
  plan restore_globals "$file" "$target" "" "container $target: creates and ALTERS roles, their passwords too"
done

for file in "${files[@]}"; do
  name="$(basename "$file")"
  if [[ "$name" =~ ^pg__(.+)__db__(.+)\.dump\.zst\.age$ ]]; then
    target="$PREFIX${BASH_REMATCH[1]}" database="${BASH_REMATCH[2]}"
    plan restore_postgres "$file" "$target" "$database" "container $target: DROPS and recreates postgres database $database"
  elif [[ "$name" =~ ^mongo__(.+)__db__(.+)\.archive\.zst\.age$ ]]; then
    target="$PREFIX${BASH_REMATCH[1]}" database="${BASH_REMATCH[2]}"
    plan restore_mongo "$file" "$target" "$database" "container $target: drops and replaces the collections of mongo database $database"
  elif [[ "$name" =~ ^volume__(.+)\.tar\.zst\.age$ ]]; then
    key="${BASH_REMATCH[1]}"
    target="$(volume_target "$key")"
    plan restore_volume "$file" "$target" "$key" "volume $target: unpacks files over its content"
  elif [[ "$name" =~ ^redis__(.+)\.rdb\.zst\.age$ ]]; then
    target="$PREFIX${BASH_REMATCH[1]}"
    plan restore_redis "$file" "$target" "" "container $target: replaces the redis data file and restarts it"
  elif [[ "$name" =~ ^rabbitmq__(.+)__definitions\.json\.zst\.age$ ]]; then
    target="$PREFIX${BASH_REMATCH[1]}"
    plan restore_rabbitmq "$file" "$target" "" "container $target: imports users, vhosts, queues and policies over its own"
  fi
done

# A confirmation that names nothing is a typo: stop before anything is touched.
for confirmed in ${CONFIRMED[@]+"${CONFIRMED[@]}"}; do
  in_list "$confirmed" ${PLAN_TARGET[@]+"${PLAN_TARGET[@]}"} ||
    die "--confirm-overwrite $confirmed names no target of this restore; nothing was done"
done

# Nothing is written until every file that is about to be used decrypts and decompresses from end to end: a database
# must never be dropped for a file that turns out to be unreadable.
NEEDED=()
for index in ${PLAN_TARGET[@]+"${!PLAN_TARGET[@]}"}; do
  if in_list "${PLAN_TARGET[$index]}" ${CONFIRMED[@]+"${CONFIRMED[@]}"}; then
    NEEDED+=("${PLAN_FILE[$index]}")
  fi
done
if [ -n "$ENV_OUT" ]; then
  in_list env.zst.age "${LISTED[@]}" || die "this run has no env.zst.age"
  [ ! -e "$ENV_OUT" ] || die "$ENV_OUT already exists; not overwriting it"
  NEEDED+=("$DIR/env.zst.age")
fi
for file in ${NEEDED[@]+"${NEEDED[@]}"}; do
  decrypt "$file" >/dev/null || die "cannot decrypt or decompress $(basename "$file"); nothing was written"
done

SKIPPED=()
for index in ${PLAN_TARGET[@]+"${!PLAN_TARGET[@]}"}; do
  target="${PLAN_TARGET[$index]}"
  if ! in_list "$target" ${CONFIRMED[@]+"${CONFIRMED[@]}"}; then
    log "NOT restored (not confirmed), would overwrite ${PLAN_WHAT[$index]}"
    in_list "$target" ${SKIPPED[@]+"${SKIPPED[@]}"} || SKIPPED+=("$target")
    continue
  fi
  file="${PLAN_FILE[$index]}"
  case "${PLAN_FUNCTION[$index]}" in
    restore_postgres | restore_mongo) arguments=("$file" "$target" "${PLAN_DATABASE[$index]}") ;;
    restore_volume) arguments=("$file" "$target" "${PLAN_DATABASE[$index]}") ;;
    *) arguments=("$file" "$target") ;;
  esac
  attempt "$(basename "$file")" "${PLAN_FUNCTION[$index]}" "${arguments[@]}"
done

if [ -n "$ENV_OUT" ]; then
  ENV_PARTIAL="$ENV_OUT"
  decrypt "$DIR/env.zst.age" >"$ENV_OUT"
  ENV_PARTIAL=""
  log "wrote the server .env to $ENV_OUT (it holds every secret: move it into place and delete other copies)"
  restored=$((restored + 1))
fi

[ "${#FAILED[@]}" -eq 0 ] || die "$restored item(s) restored, ${#FAILED[@]} FAILED: ${FAILED[*]}"
if [ "${#SKIPPED[@]}" -gt 0 ]; then
  log "$restored item(s) restored. NOTHING was written into: ${SKIPPED[*]}"
  log "To write into them, add exactly the targets you mean:$(printf ' --confirm-overwrite %s' "${SKIPPED[@]}")"
  exit 3
fi
[ "$restored" -gt 0 ] || die "nothing was restored"
log "restore finished: $restored item(s)"
