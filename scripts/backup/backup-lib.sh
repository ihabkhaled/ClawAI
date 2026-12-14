#!/usr/bin/env bash
# Shared by claw-backup.sh, claw-backup-check.sh and claw-restore.sh. Source it, never run it.
# Runbook: docs/11-runbooks/runbook-backups.md
# shellcheck disable=SC2034  # the in-container scripts and STREAM_* are read by the scripts that source this file

# Git Bash on Windows rewrites /paths in docker arguments; the containers are Linux.
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'

load_config() {
  local conf="${CLAW_BACKUP_CONF:-/etc/claw-backup/backup.env}"
  # shellcheck disable=SC1090  # root-owned config file written by infra/backup/install-backup.sh
  [ -f "$conf" ] && . "$conf"

  # Only small files live here: the lock, status, the inventory and a scratch folder for two hash lines. NO backup is
  # ever written under it: every dump goes encrypted straight to Google Drive.
  : "${CLAW_BACKUP_STATE_DIR:=/var/lib/claw-backup}"
  : "${CLAW_BACKUP_RECIPIENTS:=/etc/claw-backup/recipient.txt}"
  : "${CLAW_BACKUP_RCLONE_BIN:=/opt/claw-backup/bin/rclone}"
  : "${CLAW_BACKUP_RCLONE_CONF:=/etc/claw-backup/rclone.conf}"
  : "${CLAW_BACKUP_REMOTE:=gdrive:ClawAI-Backups}"
  : "${CLAW_BACKUP_ENV_FILE:=/srv/clawai/.env}"
  # The deployed checkout: its root package.json "version" is the release a backup is named after (the same field
  # scripts/deploy-prod.sh reads as DEPLOYMENT_VERSION).
  : "${CLAW_BACKUP_REPO:=/srv/clawai}"
  : "${CLAW_BACKUP_COMPOSE_PROJECT:=claw}"
  : "${CLAW_BACKUP_VOLUMES:=file-storage-data watchdog-archive-data}"
  # Extended regex on container names. Empty means every container on the host.
  : "${CLAW_BACKUP_CONTAINER_FILTER:=}"
  # Database containers deliberately not backed up (space separated). Anything else that is skipped fails the run.
  : "${CLAW_BACKUP_SKIP_CONTAINERS:=}"
  # Every kind that must have at least one running container, or the run fails (a database that vanished is loud).
  : "${CLAW_BACKUP_REQUIRE_KINDS:=postgres mongo redis rabbitmq}"
  # Mongo databases left out (space separated). Empty: ALL of them, logs included (owner order 2026-12-14).
  : "${CLAW_BACKUP_MONGO_EXCLUDE_DBS=}"
  # Compression before encryption (encrypted bytes cannot be compressed). -T2 -12: two worker threads at level 12 need
  # about 150 MB, so the 1 GB unit limit holds next to age, rclone and docker. -19 or --long=27 with -T0 would need
  # several hundred MB per thread and could be OOM-killed. A faster level is harmless; decompressing needs no flag.
  : "${CLAW_BACKUP_ZSTD_ARGS:=-T2 -12}"
  : "${CLAW_BACKUP_REDIS_SAVE_WAIT_SECONDS:=600}"
  # How many times one dump is retried when its pipe fails (the stream cannot be resumed, so the whole dump re-runs).
  : "${CLAW_BACKUP_CAPTURE_ATTEMPTS:=2}"
  # Sanity floor on the state directory's disk only: nothing big is ever written there.
  : "${CLAW_BACKUP_MIN_FREE_MB:=200}"
  # This server's identity. Retention only ever prunes runs that carry it.
  : "${CLAW_BACKUP_HOST_ID_FILE:=/etc/claw-backup/host-id}"
  # Every complete run younger than KEEP_DAILY days is kept; older daily runs, one a week for KEEP_WEEKLY weeks.
  : "${CLAW_BACKUP_KEEP_DAILY:=7}"
  : "${CLAW_BACKUP_KEEP_WEEKLY:=4}"
  # Pre-release and post-release runs: how many of the latest releases keep theirs.
  : "${CLAW_BACKUP_KEEP_RELEASES:=10}"
  # Minutes a release-kind run waits when the nightly run holds the lock (daily runs never wait).
  : "${CLAW_BACKUP_LOCK_WAIT_MINUTES:=30}"
  : "${CLAW_BACKUP_MAX_AGE_HOURS:=26}"
}

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

require_tools() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null 2>&1 || die "required tool not found: $tool"
  done
}

rc() {
  # Small buffers: the host has little free memory. --drive-use-trash=true: whatever is removed, by a mistake too, can
  # be taken back from Drive's trash for 30 days.
  "$CLAW_BACKUP_RCLONE_BIN" --config "$CLAW_BACKUP_RCLONE_CONF" \
    --transfers 2 --checkers 4 --buffer-size 8M --drive-chunk-size 32M --drive-use-trash=true \
    --retries 5 --retries-sleep 30s --low-level-retries 10 "$@"
}

# --------------------------------------------------------------------------- names and releases

# The release a backup belongs to: the root package.json version of the deployed checkout, with a leading v.
# Prints nothing when it cannot be read.
detect_release() {
  local file="$CLAW_BACKUP_REPO/package.json" version
  [ -r "$file" ] || return 0
  version="$(sed -nE 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' "$file" | head -n 1)"
  [ -n "$version" ] || return 0
  normalize_release "$version" 2>/dev/null || true
}

# 1.298.0 and v1.298.0 both become v1.298.0. Fails (status 1) for anything that is not a version.
normalize_release() {
  local release="${1#v}"
  [[ "$release" =~ ^[0-9]+(\.[0-9]+){1,3}([-+][0-9A-Za-z.+-]+)?$ ]] || return 1
  printf 'v%s\n' "$release"
}

# <UTC date-time>_<release>_<kind>, for example 2026-12-14T0230Z_v1.298.0_daily
make_run_id() { # $1 release, $2 kind
  printf '%s_%s_%s\n' "$(date -u +%Y-%m-%dT%H%MZ)" "$1" "$2"
}

# The id is made once and stays in the server's config. A rebuilt or second server gets another one, so it can never
# prune the runs of the first, even when it writes into the same Drive folder.
host_id() {
  local file="$CLAW_BACKUP_HOST_ID_FILE" id
  if [ ! -s "$file" ]; then
    id="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')" || return 1
    printf '%s\n' "$id" >"$file" || return 1
    chmod 0644 "$file" || return 1
  fi
  id="$(tr -d ' \r\n' <"$file")"
  [[ "$id" =~ ^[A-Za-z0-9-]{8,64}$ ]] || return 1
  printf '%s\n' "$id"
}

# --------------------------------------------------------------------------- discovery

list_containers() {
  local names
  names="$(docker ps -a --format '{{.Names}}')" || return 1
  grep -v '^claw-backup-helper' <<<"$names" | grep -E -- "${CLAW_BACKUP_CONTAINER_FILTER:-.}" | sort || true
}

# postgres | mongo | redis | rabbitmq | other. Decided by what the container IS, never by its name: first by the
# variables the official images (and images built on them) set, then by the image's own name (for example
# pgvector/pgvector or ghcr.io/firecrawl/nuq-postgres). A sidecar such as redis-exporter is not matched.
container_kind() {
  local env_lines image base
  env_lines="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1")" || return 1
  if grep -q '^PG_MAJOR=' <<<"$env_lines"; then
    echo postgres
  elif grep -qE '^MONGO_(VERSION|MAJOR)=' <<<"$env_lines"; then
    echo mongo
  elif grep -q '^REDIS_VERSION=' <<<"$env_lines"; then
    echo redis
  elif grep -q '^RABBITMQ_VERSION=' <<<"$env_lines"; then
    echo rabbitmq
  else
    image="$(docker inspect -f '{{.Config.Image}}' "$1")" || return 1
    base="${image##*/}"
    base="${base%%[:@]*}"
    case "$base" in
      postgres | pgvector | *-postgres | *-pgvector) echo postgres ;;
      mongo | *-mongo) echo mongo ;;
      redis | *-redis) echo redis ;;
      rabbitmq | *-rabbitmq) echo rabbitmq ;;
      *) echo other ;;
    esac
  fi
}

container_state() { docker inspect -f '{{.State.Status}}' "$1" 2>/dev/null || echo missing; }

in_list() {
  local needle="$1" item
  shift
  for item in "$@"; do [ "$item" = "$needle" ] && return 0; done
  return 1
}

# --------------------------------------------------------------------------- scripts that run INSIDE the containers

# shellcheck disable=SC2016  # expanded inside the container, not here
PG_LIST_SCRIPT='psql -U "${POSTGRES_USER:-postgres}" -d template1 -Atc "SELECT datname FROM pg_database WHERE datallowconn AND NOT datistemplate ORDER BY 1"'
# shellcheck disable=SC2016
PG_GLOBALS_SCRIPT='exec nice -n 19 pg_dumpall -U "${POSTGRES_USER:-postgres}" -l template1 --globals-only'
# -Z0: the custom format would compress with zlib; the host compresses everything with zstd afterwards.
# shellcheck disable=SC2016
PG_DUMP_SCRIPT='exec nice -n 19 pg_dump -U "${POSTGRES_USER:-postgres}" -Fc -Z0 -d "$1"'

# The password goes to mongosh through the environment and to the tools through a file descriptor: never on a
# command line, which every local user can read with ps.
# shellcheck disable=SC2016
MONGO_LIST_SCRIPT='exec mongosh --quiet --norc --eval '\''const a = db.getSiblingDB("admin"); if (process.env.MONGO_INITDB_ROOT_USERNAME) a.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD); a.runCommand({ listDatabases: 1, nameOnly: true }).databases.forEach((d) => print(d.name))'\'''

# $1 = tool (mongodump | mongorestore), the rest = its arguments.
# shellcheck disable=SC2016
MONGO_TOOL_SCRIPT='
tool="$1"; shift
if [ -n "${MONGO_INITDB_ROOT_USERNAME:-}" ]; then
  q="'\''"
  pw="${MONGO_INITDB_ROOT_PASSWORD//$q/$q$q}"
  exec nice -n 19 "$tool" "$@" --username="$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase=admin \
    --config=<(printf "password: %s%s%s\n" "$q" "$pw" "$q")
fi
exec nice -n 19 "$tool" "$@"
'

# $1 = seconds to wait. Saves in the background, waits until the save is over, then writes the RDB file to stdout.
# The password (REDIS_PASSWORD, set on the container) reaches redis-cli through REDISCLI_AUTH, never a command line,
# and is never printed. Plain sh (busybox in the alpine image).
# shellcheck disable=SC2016
REDIS_DUMP_SCRIPT='
max="${1:-600}"
[ -z "${REDIS_PASSWORD:-}" ] || export REDISCLI_AUTH="$REDIS_PASSWORD"
cli() { redis-cli --no-auth-warning "$@"; }
reply="$(cli BGSAVE)" || { echo "redis: BGSAVE could not be sent" >&2; exit 1; }
case "$reply" in
  *"saving started"* | *"already in progress"*) ;;
  *) echo "redis: BGSAVE was refused: $reply" >&2; exit 1 ;;
esac
i=0
while :; do
  info="$(cli INFO persistence | tr -d "\r")" || exit 1
  case "$info" in *"rdb_bgsave_in_progress:0"*) break ;; esac
  i=$((i + 1))
  [ "$i" -le "$max" ] || { echo "redis: the save did not finish in $max seconds" >&2; exit 1; }
  sleep 1
done
case "$info" in *"rdb_last_bgsave_status:ok"*) ;; *) echo "redis: the last save failed" >&2; exit 1 ;; esac
dir="$(cli CONFIG GET dir | sed -n 2p | tr -d "\r")"
file="$(cli CONFIG GET dbfilename | sed -n 2p | tr -d "\r")"
exec cat "${dir:-/data}/${file:-dump.rdb}"
'

# Users, vhosts, queues, exchanges, bindings, policies (not the queued messages: those are transient). The output must
# be the JSON document, so a banner line can never be stored as a "backup".
# shellcheck disable=SC2016
RABBIT_DUMP_SCRIPT='
out="$(rabbitmqctl -q export_definitions -)" || exit 1
case "$out" in "{"*) printf "%s\n" "$out" ;; *) echo "rabbitmq: export_definitions did not return JSON" >&2; exit 1 ;; esac
'

# The definitions arrive on stdin. rabbitmqctl rejects "-" as stdin ("File - does not exist", seen on 3.13), so they
# go through a file that lives only for this command, inside the container. They hold password hashes: the trap
# removes the file however the command ends. An interrupted restore closes stdin, so the script still reaches its end.
# shellcheck disable=SC2016
RABBIT_IMPORT_SCRIPT='
file="$(mktemp)" || exit 1
trap "rm -f \"$file\"" EXIT
trap "exit 130" HUP INT TERM
cat >"$file" && chmod 0644 "$file" && rabbitmqctl -q import_definitions "$file"
'

# --------------------------------------------------------------------------- streaming upload

# dump | zstd | age | rclone rcat: the only copy that ever exists is the one on Google Drive. Plaintext lives in pipes.
# $1 = remote file, $2 = scratch folder (two hash lines), the rest = the command that writes the plaintext to stdout.
# Sets STREAM_SHA256 and STREAM_MD5 (of the encrypted bytes) on success; returns 1 and leaves no file on failure.
stream_to_remote() {
  local dest="$1" tmp="$2" status=0
  shift 2
  rm -f "$tmp/sha.out" "$tmp/md5.out"
  STREAM_SHA256="" STREAM_MD5=""
  # shellcheck disable=SC2086  # CLAW_BACKUP_ZSTD_ARGS is a list of options
  { "$@" </dev/null | zstd -q $CLAW_BACKUP_ZSTD_ARGS | age -R "$CLAW_BACKUP_RECIPIENTS" |
    tee >(sha256sum >"$tmp/sha.out") >(md5sum >"$tmp/md5.out") | rc rcat "$dest"; } || status=$?
  if [ "$status" -ne 0 ]; then
    rc deletefile "$dest" </dev/null >/dev/null 2>&1 || true
    return 1
  fi
  # The hash tools print their line only at end of input; wait for both (a few seconds at most).
  for _ in $(seq 1 100); do
    [ -s "$tmp/sha.out" ] && [ -s "$tmp/md5.out" ] && break
    sleep 0.1
  done
  STREAM_SHA256="$(cut -d' ' -f1 <"$tmp/sha.out")" || STREAM_SHA256=""
  STREAM_MD5="$(cut -d' ' -f1 <"$tmp/md5.out")" || STREAM_MD5=""
  if [[ ! "$STREAM_SHA256" =~ ^[0-9a-f]{64}$ ]] || [[ ! "$STREAM_MD5" =~ ^[0-9a-f]{32}$ ]]; then
    # Without its checksums the upload cannot be verified: it must not stay.
    rc deletefile "$dest" </dev/null >/dev/null 2>&1 || true
    return 1
  fi
}

# --------------------------------------------------------------------------- retention (pure: no files, no network)

# <date-time>_<release>_<kind>, for example 2026-12-14T0230Z_v1.298.0_daily
RUN_ID_PATTERN='^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2})([0-9]{2})Z_([0-9A-Za-z.+-]+)_(daily|pre-release|post-release)$'

# stdin: one "<runId> <good|partial>" per line, all made by this server. $1: now, in epoch seconds. stdout: the run
# ids to delete. Each kind is judged alone.
#   any kind: every good run younger than KEEP_DAILY days is kept, however many there are in a day, so a run taken
#     after data damage can never remove the good copy from before it.
#   daily, older: the newest good run of each of the last KEEP_WEEKLY ISO weeks that have an older one. Only older runs
#     take these places, so a new run never pushes an old one out.
#   pre-release, post-release, older: every good run of the last KEEP_RELEASES releases (a release counts by its
#     newest run).
# The newest good run of each kind is always kept, however old. A partial run lives 3 days.
# A name that is not a run id is never listed.
retention_plan() {
  local now="$1" id state day week stamp epoch kind release keep
  local -A weekly=() last_week=() newest_good=() releases=() release_count=()
  while read -r id state; do
    [[ "$id" =~ $RUN_ID_PATTERN ]] || continue
    day="${BASH_REMATCH[1]}-${BASH_REMATCH[2]}-${BASH_REMATCH[3]}"
    stamp="$day ${BASH_REMATCH[4]}:${BASH_REMATCH[5]}:00"
    release="${BASH_REMATCH[6]}"
    kind="${BASH_REMATCH[7]}"
    epoch="$(date -u -d "$stamp" +%s)" || continue
    if [ "$state" != good ]; then
      [ $((now - epoch)) -ge $((3 * 86400)) ] && echo "$id"
      continue
    fi
    keep=0
    [ $((now - epoch)) -lt $((${CLAW_BACKUP_KEEP_DAILY:-7} * 86400)) ] && keep=1
    if [ -z "${newest_good[$kind]:-}" ]; then newest_good[$kind]="$id"; keep=1; fi
    if [ "$kind" = daily ]; then
      if [ $((now - epoch)) -ge $((${CLAW_BACKUP_KEEP_DAILY:-7} * 86400)) ]; then
        week="$(date -u -d "$day" +%G-%V)" || continue
        if [ "$week" != "${last_week[$kind]:-}" ]; then
          last_week[$kind]="$week"
          if [ "${weekly[$kind]:-0}" -lt "${CLAW_BACKUP_KEEP_WEEKLY:-4}" ]; then
            weekly[$kind]=$((${weekly[$kind]:-0} + 1))
            keep=1
          fi
        fi
      fi
    else
      if [ -z "${releases[$kind|$release]:-}" ]; then
        releases[$kind|$release]=1
        release_count[$kind]=$((${release_count[$kind]:-0} + 1))
      fi
      [ "${release_count[$kind]}" -le "${CLAW_BACKUP_KEEP_RELEASES:-10}" ] && keep=1
    fi
    [ "$keep" -eq 1 ] || echo "$id"
  done < <(sort -r)
}
