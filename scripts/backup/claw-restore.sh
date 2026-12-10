#!/usr/bin/env bash
# Restore from a backup made by claw-backup.sh. The age PRIVATE key is needed and is not on the server.
#
#   claw-restore.sh list                                   the runs on Google Drive
#   claw-restore.sh fetch <runId|latest> <dir>             download one run and verify its checksums
#   claw-restore.sh verify <dir> --identity KEY            checksums + every file decrypts (changes nothing)
#   claw-restore.sh restore <dir> --identity KEY (--prefix P | --overwrite-live)
#        [--only GLOB] [--env-out FILE] [--allow-partial]
#
# --prefix P          restore into containers named P<original name> and volumes named P<key> (a rehearsal)
# --overwrite-live    restore into the containers with the original names: DROPS and replaces their databases
# --only GLOB         only files whose name matches, for example 'pg__claw-pg-chat__*'
# --env-out FILE      also write the decrypted server .env to FILE (never overwrites an existing file)
#
# The target database containers must already be running. Stop the application services first.
# Runbook: docs/11-runbooks/runbook-backups.md
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=backup-lib.sh
. "$SCRIPT_DIR/backup-lib.sh"
load_config

usage() { sed -n '2,16p' "$0" >&2; exit 2; }

verify_checksums() { # $1 = dir, $2 = allow partial (0|1)
  local manifest="$1/MANIFEST.sha256"
  if [ ! -f "$manifest" ]; then
    [ "$2" -eq 1 ] && [ -f "$1/PARTIAL.sha256" ] ||
      die "no MANIFEST.sha256 in $1: this run is incomplete (use --allow-partial to restore what there is)"
    manifest="$1/PARTIAL.sha256"
  fi
  (cd "$1" && sha256sum --quiet -c "$(basename "$manifest")") || die "checksum mismatch in $1"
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
    if [ "$run" = latest ]; then
      run="$(rc lsf -R --files-only --include '/*/MANIFEST.sha256' "$CLAW_BACKUP_REMOTE" | sort | tail -n 1)"
      run="${run%/MANIFEST.sha256}"
      [ -n "$run" ] || die "no complete backup found on $CLAW_BACKUP_REMOTE"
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
while [ $# -gt 0 ]; do
  case "$1" in
    --identity) IDENTITY="${2:?}"; shift 2 ;;
    --prefix) PREFIX="${2:?}"; shift 2 ;;
    --overwrite-live) LIVE=1; shift ;;
    --only) ONLY="${2:?}"; shift 2 ;;
    --env-out) ENV_OUT="${2:?}"; shift 2 ;;
    --allow-partial) PARTIAL=1; shift ;;
    *) die "unknown argument: $1" ;;
  esac
done
require_tools age sha256sum
[ -f "$IDENTITY" ] || die "--identity must point at the age private key file"
[ -d "$DIR" ] || die "no such directory: $DIR"
verify_checksums "$DIR" "$PARTIAL"

decrypt() { age -d -i "$IDENTITY" "$1"; }

shopt -s nullglob
files=()
for file in "$DIR"/*.age; do
  # shellcheck disable=SC2053  # ONLY is a glob on purpose
  [[ "$(basename "$file")" == $ONLY ]] && files+=("$file")
done
shopt -u nullglob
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
  # admin holds the users: dropping it would remove the account doing the restore, so it is only added to.
  local drop=(--drop)
  [ "$3" = admin ] && drop=()
  decrypt "$1" | docker exec -i "$2" bash -c "$MONGO_TOOL_SCRIPT" bash mongorestore \
    --quiet --archive --gzip "${drop[@]}"
}

restore_volume() { # $1 = file, $2 = volume key
  local volume
  if [ -n "$PREFIX" ]; then
    volume="$PREFIX$2"
  else
    volume="$(docker volume ls -q \
      --filter "label=com.docker.compose.project=$CLAW_BACKUP_COMPOSE_PROJECT" \
      --filter "label=com.docker.compose.volume=$2" | head -n 1)"
    if [ -z "$volume" ]; then
      # A new server: create it with the labels compose expects, so the stack adopts it.
      volume="${CLAW_BACKUP_COMPOSE_PROJECT}_$2"
      docker volume create --label "com.docker.compose.project=$CLAW_BACKUP_COMPOSE_PROJECT" \
        --label "com.docker.compose.volume=$2" "$volume" >/dev/null || return 1
    fi
  fi
  if [ -z "$HELPER_IMAGE" ]; then
    HELPER_IMAGE="$(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^(pgvector/pgvector|postgres):' | head -n 1)"
    [ -n "$HELPER_IMAGE" ] || HELPER_IMAGE=pgvector/pgvector:pg16
  fi
  log "restoring files into volume $volume"
  decrypt "$1" | docker run --rm -i --network none --user 0 -v "$volume:/data" --entrypoint tar "$HELPER_IMAGE" \
    -C /data --numeric-owner -xpzf -
}

# Roles first: a database cannot be created for an owner that does not exist yet.
for file in "${files[@]}"; do
  name="$(basename "$file")"
  [[ "$name" =~ ^pg__(.+)__globals\.sql\.age$ ]] || continue
  attempt "$name" restore_globals "$file" "$PREFIX${BASH_REMATCH[1]}"
done

for file in "${files[@]}"; do
  name="$(basename "$file")"
  if [[ "$name" =~ ^pg__(.+)__db__(.+)\.dump\.age$ ]]; then
    attempt "$name" restore_postgres "$file" "$PREFIX${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  elif [[ "$name" =~ ^mongo__(.+)__db__(.+)\.archive\.gz\.age$ ]]; then
    attempt "$name" restore_mongo "$file" "$PREFIX${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
  elif [[ "$name" =~ ^volume__(.+)\.tar\.gz\.age$ ]]; then
    attempt "$name" restore_volume "$file" "${BASH_REMATCH[1]}"
  fi
done

if [ -n "$ENV_OUT" ]; then
  [ -f "$DIR/env.age" ] || die "this run has no env.age"
  [ ! -e "$ENV_OUT" ] || die "$ENV_OUT already exists; not overwriting it"
  decrypt "$DIR/env.age" >"$ENV_OUT"
  log "wrote the server .env to $ENV_OUT (it holds every secret: move it into place and delete other copies)"
  restored=$((restored + 1))
fi

[ "${#FAILED[@]}" -eq 0 ] || die "$restored item(s) restored, ${#FAILED[@]} FAILED: ${FAILED[*]}"
[ "$restored" -gt 0 ] || die "nothing was restored"
log "restore finished: $restored item(s)"
