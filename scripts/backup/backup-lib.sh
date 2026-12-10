#!/usr/bin/env bash
# Shared by claw-backup.sh, claw-backup-check.sh and claw-restore.sh. Source it, never run it.
# Runbook: docs/11-runbooks/runbook-backups.md

# Git Bash on Windows rewrites /paths in docker arguments; the containers are Linux.
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'

load_config() {
  local conf="${CLAW_BACKUP_CONF:-/etc/claw-backup/backup.env}"
  # shellcheck disable=SC1090  # root-owned config file written by infra/backup/install-backup.sh
  [ -f "$conf" ] && . "$conf"

  : "${CLAW_BACKUP_DIR:=/var/backups/claw-backup}"
  : "${CLAW_BACKUP_STATE_DIR:=/var/lib/claw-backup}"
  : "${CLAW_BACKUP_RECIPIENTS:=/etc/claw-backup/recipient.txt}"
  : "${CLAW_BACKUP_RCLONE_BIN:=/opt/claw-backup/bin/rclone}"
  : "${CLAW_BACKUP_RCLONE_CONF:=/etc/claw-backup/rclone.conf}"
  : "${CLAW_BACKUP_REMOTE:=gdrive:ClawAI-Backups}"
  : "${CLAW_BACKUP_ENV_FILE:=/srv/clawai/.env}"
  : "${CLAW_BACKUP_COMPOSE_PROJECT:=claw}"
  : "${CLAW_BACKUP_VOLUMES:=file-storage-data watchdog-archive-data}"
  # Extended regex on container names. Empty means every container on the host.
  : "${CLAW_BACKUP_CONTAINER_FILTER:=}"
  # Database containers deliberately not backed up (space separated). Anything else that is skipped fails the run.
  : "${CLAW_BACKUP_SKIP_CONTAINERS:=}"
  # Operational logs with a 30-day TTL: most of the shared MongoDB, worthless after a restore.
  : "${CLAW_BACKUP_MONGO_EXCLUDE_DBS=claw_server_logs claw_client_logs}"
  : "${CLAW_BACKUP_MIN_FREE_GB:=20}"
  : "${CLAW_BACKUP_KEEP_DAILY:=7}"
  : "${CLAW_BACKUP_KEEP_WEEKLY:=4}"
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
  # Small buffers: the host has little free memory. --drive-use-trash=false: pruned backups must free Drive quota.
  "$CLAW_BACKUP_RCLONE_BIN" --config "$CLAW_BACKUP_RCLONE_CONF" \
    --transfers 2 --checkers 4 --buffer-size 8M --drive-chunk-size 32M --drive-use-trash=false \
    --retries 5 --retries-sleep 30s --low-level-retries 10 "$@"
}

# --------------------------------------------------------------------------- discovery

list_containers() {
  local names
  names="$(docker ps -a --format '{{.Names}}')" || return 1
  grep -v '^claw-backup-helper' <<<"$names" | grep -E -- "${CLAW_BACKUP_CONTAINER_FILTER:-.}" | sort || true
}

# postgres | mongo | other. Decided by the variables the official images (and images built on them) set.
container_kind() {
  local env_lines
  env_lines="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$1")" || return 1
  if grep -q '^PG_MAJOR=' <<<"$env_lines"; then
    echo postgres
  elif grep -qE '^MONGO_(VERSION|MAJOR)=' <<<"$env_lines"; then
    echo mongo
  else
    echo other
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
# shellcheck disable=SC2016
PG_DUMP_SCRIPT='exec nice -n 19 pg_dump -U "${POSTGRES_USER:-postgres}" -Fc -d "$1"'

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

# --------------------------------------------------------------------------- retention (pure: no files, no network)

# stdin: one "<runId> <good|partial>" per line. $1: now, in epoch seconds. stdout: the run ids to delete.
# Keeps the newest good run of each of the last KEEP_DAILY days that have one, and of each of the last KEEP_WEEKLY
# ISO weeks that have one. The newest good run is always kept, however old. A partial run lives 3 days.
# A name that is not a run id is never listed.
retention_plan() {
  local now="$1" id state day week stamp epoch
  local daily=0 weekly=0 last_day="" last_week="" newest_good="" keep
  while read -r id state; do
    [[ "$id" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || continue
    day="${id:0:4}-${id:4:2}-${id:6:2}"
    if [ "$state" != good ]; then
      stamp="$day ${id:9:2}:${id:11:2}:${id:13:2}"
      epoch="$(date -u -d "$stamp" +%s)" || continue
      [ $((now - epoch)) -ge $((3 * 86400)) ] && echo "$id"
      continue
    fi
    keep=0
    if [ -z "$newest_good" ]; then newest_good="$id"; keep=1; fi
    if [ "$day" != "$last_day" ]; then
      last_day="$day"
      if [ "$daily" -lt "${CLAW_BACKUP_KEEP_DAILY:-7}" ]; then daily=$((daily + 1)); keep=1; fi
    fi
    week="$(date -u -d "$day" +%G-%V)" || continue
    if [ "$week" != "$last_week" ]; then
      last_week="$week"
      if [ "$weekly" -lt "${CLAW_BACKUP_KEEP_WEEKLY:-4}" ]; then weekly=$((weekly + 1)); keep=1; fi
    fi
    [ "$keep" -eq 1 ] || echo "$id"
  done < <(sort -r)
}
