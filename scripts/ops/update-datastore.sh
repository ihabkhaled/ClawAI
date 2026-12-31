#!/usr/bin/env bash
# Moves ONE database, Redis or RabbitMQ container to the newest patch of the same line, on the same volume. A deploy
# never recreates these containers, so this is an operator step. Dry run by default: nothing changes without --apply.
#
#   update-datastore.sh <service> [--apply] [--no-pull] [--max-backup-age MINUTES] [--health-timeout SECONDS]
#   update-datastore.sh <service> --extensions [--apply]   ALTER EXTENSION vector UPDATE (PostgreSQL, after the update)
#   update-datastore.sh <service> --rollback [--apply]     back to the image the container ran before the last update
# RabbitMQ: an older patch cannot read what a newer one wrote, so the update also copies its stopped data folder, and
# --rollback puts that copy back (what arrived in between is lost).
#
# <service> is a compose service of the databases file: pg-<name>, mongodb, mongo-security-watchdog, redis, rabbitmq.
# --apply refuses without a good, verified backup of that container younger than --max-backup-age (default 120).
# It refuses another major line, an older version, another Debian release for PostgreSQL (collation rules) and Redis
# with no persistence, a store that is already damaged, and a RabbitMQ way back whose copy is older than
# --max-backup-age. It never runs beside a deploy or a backup. No password is printed or put on a command line.
# Exit: 0 done (or dry run), 1 failed (the message says what state it is in), 2 wrong arguments, 3 refused and nothing
#       changed, 75 another update, a deploy or a backup is running.
# Runbook: docs/11-runbooks/runbook-database-recovery.md, "Image versions and planned updates".
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SELF="$SCRIPT_DIR/$(basename "${BASH_SOURCE[0]}")"
# shellcheck source=../backup/backup-lib.sh
. "$SCRIPT_DIR/../backup/backup-lib.sh"

usage_error() {
  log "ERROR: $*" >&2
  sed -n '2,19p' "$SELF" >&2
  exit 2
}
refuse() { log "REFUSED: $*. Nothing was changed." >&2; exit 3; }

SERVICE="" APPLY=0 MODE=update PULL=1 MAX_AGE="" HEALTH_TIMEOUT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1; shift ;;
    --no-pull) PULL=0; shift ;;
    --extensions) MODE=extensions; shift ;;
    --rollback) MODE=rollback; shift ;;
    --max-backup-age) MAX_AGE="${2:-}"; shift 2 || usage_error "--max-backup-age needs a value" ;;
    --health-timeout) HEALTH_TIMEOUT="${2:-}"; shift 2 || usage_error "--health-timeout needs a value" ;;
    -h | --help) sed -n '2,19p' "$SELF"; exit 0 ;;
    -*) usage_error "unknown argument: $1" ;;
    *) [ -z "$SERVICE" ] || usage_error "one service at a time"; SERVICE="$1"; shift ;;
  esac
done
[[ "$SERVICE" =~ ^(pg-[a-z0-9-]+|mongodb|mongo-security-watchdog|redis|rabbitmq)$ ]] ||
  usage_error "name one service: pg-<name>, mongodb, mongo-security-watchdog, redis or rabbitmq"

load_config
MAX_AGE="${MAX_AGE:-${CLAW_UPDATE_MAX_BACKUP_AGE_MINUTES:-120}}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-${CLAW_UPDATE_HEALTH_TIMEOUT_SECONDS:-300}}"
[[ "$MAX_AGE" =~ ^[0-9]+$ ]] || usage_error "--max-backup-age must be a whole number of minutes"
[[ "$HEALTH_TIMEOUT" =~ ^[0-9]+$ ]] || usage_error "--health-timeout must be a whole number of seconds"
: "${CLAW_UPDATE_COMPOSE_FILE:=$SCRIPT_DIR/../../docker/docker-compose.prod.databases.yml}"
: "${CLAW_UPDATE_STATE_DIR:=/var/lib/claw-datastore-update}"
: "${CLAW_UPDATE_DEPLOY_STATE_DIR:=$SCRIPT_DIR/../../.deploy}" # STATE_DIR of scripts/deploy-prod.sh
# A long stop: Redis writes its data file and MongoDB checkpoints on the way down; a kill would lose that.
: "${CLAW_UPDATE_STOP_TIMEOUT_SECONDS:=120}"

require_tools docker sort tar
[ -r "$CLAW_UPDATE_COMPOSE_FILE" ] || die "no compose file at $CLAW_UPDATE_COMPOSE_FILE"
[ -r "$CLAW_BACKUP_ENV_FILE" ] || die "cannot read $CLAW_BACKUP_ENV_FILE (run as root)"

STATE_FILE="$CLAW_UPDATE_STATE_DIR/$SERVICE.state"
OVERRIDE_FILE="$CLAW_UPDATE_STATE_DIR/$SERVICE.override.yml"
PREVIOUS_TAG="claw-previous/$SERVICE:latest"
DATA_COPY="$CLAW_UPDATE_STATE_DIR/$SERVICE.data.tar"
DATA_PATH=/var/lib/rabbitmq
TMP_DIR="$(mktemp -d)"

# "unchanged" while the container is stopped and its data was not touched, "checked" once the new container has the
# right volume: in both cases an early end (an error, a closed SSH session) starts it, so the store never stays down.
SWAP=""
on_exit() {
  local code=$?
  trap '' HUP INT TERM PIPE
  if [ -n "$SWAP" ]; then
    if docker start "$NAME" >/dev/null; then
      [ "$SWAP" = checked ] || log "$NAME was started again unchanged" >&2 || true
    else
      log "ERROR: $NAME is stopped and could not be started again" >&2 || true
    fi
  fi
  rm -rf "$TMP_DIR"
  exit "$code"
}
trap on_exit EXIT
trap 'exit 143' HUP INT TERM PIPE

# Never `compose config` without --images or --hash: the full output holds every password.
compose() {
  docker compose --env-file "$CLAW_BACKUP_ENV_FILE" -p "$CLAW_BACKUP_COMPOSE_PROJECT" -f "$CLAW_UPDATE_COMPOSE_FILE" "$@"
}

inspect() { docker inspect -f "$1" "$2"; }
env_of() { sed -n "s/^$1=//p" <<<"$2" | head -n 1 | tr -d '\r'; }

version_of() { # $1 kind, $2 env lines
  case "$1" in
    postgres) env_of PG_VERSION "$2" ;;
    mongo) env_of MONGO_VERSION "$2" ;;
    redis) env_of REDIS_VERSION "$2" ;;
    rabbitmq) env_of RABBITMQ_VERSION "$2" ;;
  esac
}

line_of() { # $1 kind, $2 version: what may not change. PostgreSQL: the major; the others: major.minor.
  if [ "$1" = postgres ]; then
    sed -E 's/^([0-9]+).*/\1/' <<<"$2"
  else
    sed -E 's/^([0-9]+\.[0-9]+).*/\1/' <<<"$2"
  fi
}

# The Debian build a PostgreSQL package was made for (pgdg12, pgdg13): another one means another glibc.
debian_of() { grep -oE 'pgdg[0-9]+' <<<"$1" | head -n 1 || true; }

volumes_of() { inspect '{{range .Mounts}}{{if eq .Type "volume"}}{{.Destination}}={{.Name}};{{end}}{{end}}' "$1" | tr ';' '\n' | grep -v '^/data/configdb=' | grep . | sort || true; }
# shellcheck disable=SC2016  # a docker template, not a shell variable
networks_of() { inspect '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}};{{end}}' "$1" | tr ';' '\n' | grep . | sort || true; }

# "<mount path>=<volume name>" for every named volume the compose file gives the service. The full configuration holds
# every password: it goes straight into awk, which prints nothing else.
declared_volumes() {
  compose config "$SERVICE" | awk '
    { sub(/\r$/, "") }
    /^[^ ]/ { section = $1; next }
    section == "services:" && /^      - / { type = ($2 == "type:") ? $3 : ""; source = ""; next }
    section == "services:" && type == "volume" && /^        source: / { source = $2; next }
    section == "services:" && type == "volume" && /^        target: / { if (source != "") mount[$2] = source; next }
    section == "volumes:" && /^  [^ ]/ { key = $1; sub(/:$/, "", key); next }
    section == "volumes:" && /^    name: / { name[key] = $2 }
    END { for (path in mount) print path "=" name[mount[path]] }'
}

# --------------------------------------------------------------------------- what the store holds (names and counts only)

# shellcheck disable=SC2016  # expanded inside the container
PG_QUERY_SCRIPT='exec psql -X -q -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "$1" -At -F "	" -c "$2"'
PG_ROWS_SQL="SELECT format('%I.%I', n.nspname, c.relname), (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r', 'm') AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' ORDER BY 1"
PG_SEQUENCES_SQL="SELECT format('%I.%I', schemaname, sequencename), coalesce(last_value, 0) FROM pg_sequences ORDER BY 1"
PG_INVALID_SQL="SELECT count(*) FROM pg_index WHERE NOT indisvalid OR NOT indisready"
PG_COLLATION_SQL="SELECT CASE WHEN datcollversion IS DISTINCT FROM pg_database_collation_actual_version(oid) THEN 'mismatch' ELSE 'ok' END FROM pg_database WHERE datname = current_database()"
PG_VECTOR_SQL="SELECT e.extversion, a.default_version FROM pg_extension e JOIN pg_available_extensions a ON a.name = e.extname WHERE e.extname = 'vector'"

pg_query() { docker exec "$1" sh -c "$PG_QUERY_SCRIPT" sh "$2" "$3" </dev/null | tr -d '\r'; }
# A database name is data, never part of a program: every caller gets only plain names, or a stop (status 2). Never
# skip one: comparing its rows is what proves that nothing was lost.
pg_databases() {
  local names name
  names="$(docker exec "$1" sh -c "$PG_LIST_SCRIPT" </dev/null | tr -d '\r')" || return 1
  while IFS= read -r name; do
    [[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || {
      log "ERROR: unexpected database name in $1: $(printf '%q' "$name"). Rename or drop it, or update by hand." >&2
      return 2
    }
  done <<<"$names"
  printf '%s\n' "$names"
}
# $1 = text put in front of every line, stdin = the lines. The text is data: it never reaches a sed or awk program.
prefix_lines() {
  local line
  while IFS= read -r line; do printf '%s %s\n' "$1" "$line"; done
}

# shellcheck disable=SC2016
MONGO_FACTS_SCRIPT='exec mongosh --quiet --norc --eval '\''const a = db.getSiblingDB("admin"); if (process.env.MONGO_INITDB_ROOT_USERNAME) a.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD); print("fcv\t" + a.runCommand({ getParameter: 1, featureCompatibilityVersion: 1 }).featureCompatibilityVersion.version); a.runCommand({ listDatabases: 1, nameOnly: true }).databases.map((d) => d.name).filter((n) => !["admin", "config", "local"].includes(n)).forEach((n) => { const d = db.getSiblingDB(n); d.getCollectionInfos({ type: "collection" }).forEach((c) => { const coll = d.getCollection(c.name); print("docs " + n + "." + c.name + "\t" + coll.countDocuments({})); print("indexes " + n + "." + c.name + "\t" + coll.getIndexes().length); }); });'\'''

# shellcheck disable=SC2016
REDIS_FACTS_SCRIPT='
[ -z "${REDIS_PASSWORD:-}" ] || export REDISCLI_AUTH="$REDIS_PASSWORD"
cli() { redis-cli --no-auth-warning "$@" | tr -d "\r"; }
printf "keys\t%s\n" "$(cli DBSIZE)"
printf "save\t%s\n" "$(cli CONFIG GET save | sed -n 2p)"
printf "appendonly\t%s\n" "$(cli CONFIG GET appendonly | sed -n 2p)"
'

# Names are percent-free in ClawAI; a tab separates them from their values.
# shellcheck disable=SC2016
RABBIT_FACTS_SCRIPT='
vhosts="$(rabbitmqctl -q list_vhosts --no-table-headers name)" || exit 1
printf "%s\n" "$vhosts" | while read -r vhost; do
  printf "vhost %s\t1\n" "$vhost"
  queues="$(rabbitmqctl -q list_queues -p "$vhost" --no-table-headers name durable messages </dev/null)" || exit 1
  printf "%s\n" "$queues" | awk -F"\t" -v v="$vhost" "\$2 == \"true\" { printf \"queue %s %s\t%s\n\", v, \$1, \$3 }"
done || exit 1
users="$(rabbitmqctl -q list_users --no-table-headers)" || exit 1
printf "%s\n" "$users" | awk -F"\t" "{ printf \"user %s\t1\n\", \$1 }"
flags="$(rabbitmqctl -q list_feature_flags --no-table-headers name state)" || exit 1
printf "%s\n" "$flags" | awk -F"\t" "{ printf \"flag %s\t%s\n\", \$1, \$2 }"
'

# $1 kind, $2 container. Prints "key<TAB>value" lines. Fails when the store does not answer.
store_facts() {
  local db databases out
  case "$1" in
    postgres)
      databases="$(pg_databases "$2")" || return $?
      [ -n "$databases" ] || return 1
      while IFS= read -r db; do
        printf 'database %s\t1\n' "$db"
        out="$(pg_query "$2" "$db" "$PG_ROWS_SQL")" || return 1
        [ -z "$out" ] || prefix_lines "rows $db" <<<"$out"
        out="$(pg_query "$2" "$db" "$PG_SEQUENCES_SQL")" || return 1
        [ -z "$out" ] || prefix_lines "sequence $db" <<<"$out"
        out="$(pg_query "$2" "$db" "$PG_INVALID_SQL")" || return 1
        printf 'invalid-indexes %s\t%s\n' "$db" "$out"
        out="$(pg_query "$2" "$db" "$PG_COLLATION_SQL")" || return 1
        printf 'collation %s\t%s\n' "$db" "$out"
        out="$(pg_query "$2" "$db" "$PG_VECTOR_SQL")" || return 1
        [ -z "$out" ] || printf 'vector %s\t%s\n' "$db" "$(tr '\t' ' ' <<<"$out")"
      done <<<"$databases"
      ;;
    mongo) docker exec "$2" bash -c "$MONGO_FACTS_SCRIPT" </dev/null | tr -d '\r' ;;
    redis) docker exec "$2" sh -c "$REDIS_FACTS_SCRIPT" </dev/null | tr -d '\r' ;;
    rabbitmq) docker exec "$2" sh -c "$RABBIT_FACTS_SCRIPT" </dev/null | tr -d '\r' ;;
  esac
}

# $1 facts before (may be empty: nothing to compare with), $2 facts after. Prints FAIL and note lines; returns 1 when anything failed.
compare_facts() {
  awk -F'\t' '
    side == 1 { before[$1] = $2; next }
    { after[$1] = $2 }
    END {
      for (key in after) {
        split(key, part, " ")
        if (part[1] == "invalid-indexes" && after[key] + 0 > 0) { print "FAIL " key ": " after[key]; bad = 1 }
        if (part[1] == "collation" && after[key] != "ok") { print "FAIL " key ": " after[key]; bad = 1 }
      }
      for (key in before) {
        split(key, part, " ")
        if (!(key in after)) { print "FAIL gone after the update: " key; bad = 1; continue }
        was = before[key]; now = after[key]
        if (was == now) continue
        what = part[1]
        if ((what == "rows" || what == "sequence") && now + 0 < was + 0) { print "FAIL " key ": " was " -> " now; bad = 1 }
        else if (what == "indexes" && now + 0 < was + 0) { print "FAIL " key ": " was " -> " now; bad = 1 }
        else if ((what == "docs" || what == "keys") && now + 0 == 0 && was + 0 > 0) { print "FAIL " key ": " was " -> 0"; bad = 1 }
        else if (what == "fcv") { print "FAIL feature compatibility version: " was " -> " now; bad = 1 }
        else print "note " key ": " was " -> " now
      }
      exit bad
    }' side=1 "$1" side=2 "$2"
}

# --------------------------------------------------------------------------- the container as it runs now

container_id="$(compose ps -a -q "$SERVICE")" || die "docker compose cannot read the service $SERVICE"
[ -n "$container_id" ] || refuse "$SERVICE has no container in project $CLAW_BACKUP_COMPOSE_PROJECT"
[ "$(wc -l <<<"$container_id")" -eq 1 ] || refuse "$SERVICE has more than one container"
NAME="$(inspect '{{.Name}}' "$container_id")"
NAME="${NAME#/}"
KIND="$(container_kind "$NAME")" || die "cannot inspect $NAME"
[ "$KIND" != other ] || refuse "$NAME is not a database, Redis or RabbitMQ container"
RUNNING_ENV="$(inspect '{{range .Config.Env}}{{println .}}{{end}}' "$NAME")"
RUNNING_VERSION="$(version_of "$KIND" "$RUNNING_ENV")"
RUNNING_IMAGE="$(inspect '{{.Image}}' "$NAME")"
RUNNING_HOSTNAME="$(inspect '{{.Config.Hostname}}' "$NAME")"
[ -n "$RUNNING_VERSION" ] || refuse "cannot read the version of $NAME"
TARGET_REF="$(compose config --images "$SERVICE" | tail -n 1 | tr -d '\r')"
[ -n "$TARGET_REF" ] || die "the compose file names no image for $SERVICE"

backup_problem() { # prints why the backup is not good enough; prints nothing when it is
  local stamp age databases db
  [ -r "$CLAW_BACKUP_STATE_DIR/last-success" ] || { echo "no successful backup was ever recorded"; return; }
  stamp="$(tr -d ' \r\n' <"$CLAW_BACKUP_STATE_DIR/last-success")"
  [[ "$stamp" =~ ^[1-9][0-9]{0,11}$ ]] || { echo "the last-success time is unreadable"; return; }
  [ "$stamp" -le "$(date -u +%s)" ] || { echo "the last-success time is in the future (was the clock changed?)"; return; }
  age=$((($(date -u +%s) - stamp) / 60))
  [ "$age" -le "$MAX_AGE" ] || { echo "the last good backup is $age minutes old (limit $MAX_AGE)"; return; }
  grep -q '"lastRunOk":true' "$CLAW_BACKUP_STATE_DIR/status.json" 2>/dev/null ||
    { echo "the latest backup run failed"; return; }
  grep -qE "^$KIND:$NAME(:|\$)" "$CLAW_BACKUP_STATE_DIR/inventory" 2>/dev/null ||
    { echo "the last good backup does not hold $NAME"; return; }
  [ "$KIND" = postgres ] || return 0
  databases="$(pg_databases "$NAME")" || { echo "the databases of $NAME cannot be listed"; return; }
  while IFS= read -r db; do
    grep -qxF "postgres:$NAME:db:$db" "$CLAW_BACKUP_STATE_DIR/inventory" ||
      { echo "the last good backup does not hold the database $db of $NAME"; return; }
  done <<<"$databases"
}
BACKUP_HINT="take one with: sudo bash scripts/backup/claw-backup.sh --no-prune"

take_lock() {
  require_tools flock
  mkdir -p "$CLAW_UPDATE_STATE_DIR"
  exec 8>"$CLAW_UPDATE_STATE_DIR/lock"
  flock -n 8 || busy "another update is running"
  # Their lock files are only opened for reading, and never made here: a deploy.lock owned by root would stop every
  # deploy. Both locks are held until this script ends, so neither can start in the middle.
  if [ -e "$CLAW_UPDATE_DEPLOY_STATE_DIR/deploy.lock" ]; then
    exec 7<"$CLAW_UPDATE_DEPLOY_STATE_DIR/deploy.lock"
    flock -n 7 || busy "a deploy is running"
  fi
  [ ! -d "$CLAW_UPDATE_DEPLOY_STATE_DIR/deploy.lock.d" ] || busy "a deploy is running (deploy.lock.d exists)"
  if [ -e "$CLAW_BACKUP_STATE_DIR/lock" ]; then
    exec 9<"$CLAW_BACKUP_STATE_DIR/lock"
    flock -n 9 || busy "a backup is running"
  fi
}
busy() { log "$1; nothing done" >&2; exit 75; }

# The state file: what the container ran before the last update, and RESULT=open from the stop until the checks pass, then passed.
state_value() { sed -n "s/^$1=//p" "$STATE_FILE" 2>/dev/null | head -n 1 || true; }
set_result() {
  { grep -v '^RESULT=' "$STATE_FILE" || true; echo "RESULT=$1"; } >"$STATE_FILE.part" && mv "$STATE_FILE.part" "$STATE_FILE"
}

# --------------------------------------------------------------------------- extensions

if [ "$MODE" = extensions ]; then
  [ "$KIND" = postgres ] || refuse "--extensions is for PostgreSQL services"
  if [ "$APPLY" -eq 1 ]; then
    take_lock
    problem="$(backup_problem)"
    [ -z "$problem" ] || refuse "$problem; $BACKUP_HINT"
  fi
  databases="$(pg_databases "$NAME")" || die "cannot list the databases of $NAME"
  while IFS= read -r db; do
    versions="$(pg_query "$NAME" "$db" "$PG_VECTOR_SQL")" || die "cannot read the extensions of $db"
    [ -n "$versions" ] || continue
    read -r installed available <<<"$versions"
    if [ "$installed" = "$available" ]; then
      log "$db: vector $installed is current"
    elif [ "$APPLY" -eq 1 ]; then
      pg_query "$NAME" "$db" "ALTER EXTENSION vector UPDATE" || die "$db: ALTER EXTENSION vector UPDATE failed"
      log "$db: vector $installed -> $available. --rollback is now closed: the way back is the backup"
    else
      log "dry run: $db: vector $installed -> $available (add --apply)"
    fi
  done <<<"$databases"
  exit 0
fi

# --------------------------------------------------------------------------- plan and refusals

log "service $SERVICE, container $NAME ($KIND), running $RUNNING_VERSION"

running_hash="$(inspect '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$NAME")"
file_hash="$(compose config --hash "$SERVICE" | awk '{ print $2 }' | tr -d '\r')"
[ "$running_hash" = "$file_hash" ] ||
  log "NOTE: the running definition differs from the compose file; recreating applies the file's definition too"

if [ "$MODE" = rollback ]; then
  [ -r "$STATE_FILE" ] || refuse "no earlier update of $SERVICE is recorded in $CLAW_UPDATE_STATE_DIR"
  OLD_VERSION="$(state_value OLD_VERSION)"
  OLD_DIGEST="$(state_value OLD_DIGEST)"
  OLD_VECTOR="$(state_value OLD_VECTOR)"
  [ "$(line_of "$KIND" "$OLD_VERSION")" = "$(line_of "$KIND" "$RUNNING_VERSION")" ] ||
    refuse "the recorded image ($OLD_VERSION) is of another line than $RUNNING_VERSION"
  if [ "$KIND" = postgres ] && [ -n "$OLD_VECTOR" ]; then
    databases="$(pg_databases "$NAME")" || die "cannot list the databases of $NAME"
    while IFS= read -r db; do
      installed="$(pg_query "$NAME" "$db" "SELECT extversion FROM pg_extension WHERE extname = 'vector'")" ||
        die "cannot read the extensions of $db"
      [ -z "$installed" ] || [ "$(printf '%s\n%s\n' "$installed" "$OLD_VECTOR" | sort -V | tail -n 1)" = "$OLD_VECTOR" ] ||
        refuse "$db has vector $installed and the old image only ships $OLD_VECTOR; restore from the backup instead"
    done <<<"$databases"
  fi
  TARGET_REF="$PREVIOUS_TAG"
  if ! docker image inspect "$PREVIOUS_TAG" >/dev/null 2>&1; then
    [ -n "$OLD_DIGEST" ] || refuse "the old image $PREVIOUS_TAG is gone and no digest was recorded"
    TARGET_REF="$OLD_DIGEST"
  fi
  log "way back: $RUNNING_VERSION -> $OLD_VERSION"
  if [ "$KIND" = rabbitmq ]; then
    [ -s "$DATA_COPY" ] || refuse "there is no copy of the data from before the update ($DATA_COPY)"
    copy_age=$((($(date -u +%s) - $(date -u -r "$DATA_COPY" +%s)) / 60))
    [ "$copy_age" -le "$MAX_AGE" ] ||
      refuse "the copy from before the update is $copy_age minutes old (limit $MAX_AGE), and everything newer would be lost; to accept that, pass --max-backup-age $((copy_age + 60))"
    log "the data from before the update ($copy_age minutes ago) is put back: messages and definitions added since then are lost"
  fi
  [ "$APPLY" -eq 1 ] || { log "dry run: add --apply to go back"; exit 0; }
  take_lock
else
  if [ "$APPLY" -eq 0 ]; then
    problem="$(backup_problem)"
    if [ -z "$problem" ]; then log "backup: good"; else log "backup: --apply would refuse, $problem"; fi
    if target_env="$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$TARGET_REF" 2>/dev/null)"; then
      log "local copy of $TARGET_REF is $(version_of "$KIND" "$target_env"); --apply pulls the newest first"
    else
      log "$TARGET_REF is not on this host yet; --apply pulls it"
    fi
    log "dry run: --apply would pull $TARGET_REF, stop $NAME, recreate it on the same volume and check the data"
    exit 0
  fi
  take_lock
  problem="$(backup_problem)"
  [ -z "$problem" ] || refuse "$problem; $BACKUP_HINT"
  if [ "$PULL" -eq 1 ]; then
    compose pull "$SERVICE" || refuse "could not pull $TARGET_REF"
  fi
fi

target_env="$(docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$TARGET_REF")" ||
  refuse "$TARGET_REF is not on this host"
TARGET_IMAGE="$(docker image inspect -f '{{.Id}}' "$TARGET_REF")"
TARGET_VERSION="$(version_of "$KIND" "$target_env")"
[ -n "$TARGET_VERSION" ] || refuse "cannot read the version of $TARGET_REF"

WAY_BACK="way back: sudo bash scripts/ops/update-datastore.sh $SERVICE --rollback --apply"
fail() { log "STOPPED: $*" >&2; log "$WAY_BACK" >&2; exit 1; }
LAST_FACTS="$CLAW_UPDATE_STATE_DIR/$SERVICE.last-facts" # what the store held when the last swap began

if [ "$TARGET_IMAGE" = "$RUNNING_IMAGE" ]; then
  # A run that ended before its checks passed must not look finished the next time.
  if [ "$(state_value RESULT)" = open ]; then
    log "the last run did not finish; checking the data again"
    store_facts "$KIND" "$NAME" >"$TMP_DIR/after" || fail "$NAME does not answer"
    [ -r "$LAST_FACTS" ] || fail "what $NAME held before is not recorded, so it cannot be compared"
    compare_facts "$LAST_FACTS" "$TMP_DIR/after" || fail "the data checks failed"
    set_result passed
    log "DONE: $SERVICE runs $RUNNING_VERSION, data checks passed"
    exit 0
  fi
  log "$NAME already runs this image ($RUNNING_VERSION); nothing to do"
  exit 0
fi
[ "$(line_of "$KIND" "$TARGET_VERSION")" = "$(line_of "$KIND" "$RUNNING_VERSION")" ] ||
  refuse "$TARGET_VERSION is another line than $RUNNING_VERSION; this script only moves within a line"
if [ "$KIND" = postgres ]; then
  from="$(debian_of "$RUNNING_VERSION")" to="$(debian_of "$TARGET_VERSION")"
  # pgdg12 and pgdg120 are the same Debian: compare the major number only.
  [ -n "$from" ] && [ "${from:4:2}" = "${to:4:2}" ] ||
    refuse "the images are built for different Debian releases (${from:-unknown} and ${to:-unknown}); collation rules differ"
fi
if [ "$MODE" = update ] && [ "$(printf '%s\n%s\n' "$RUNNING_VERSION" "$TARGET_VERSION" | sort -V | tail -n 1)" != "$TARGET_VERSION" ]; then
  refuse "$TARGET_VERSION is older than $RUNNING_VERSION"
fi

[ "$(inspect '{{.State.Status}}' "$NAME")" = running ] || [ "$MODE" = rollback ] || refuse "$NAME is not running"
facts=1
if [ "$(inspect '{{.State.Status}}' "$NAME")" = running ]; then
  facts=0
  store_facts "$KIND" "$NAME" >"$TMP_DIR/before" || facts=$?
fi
if [ "$facts" -ne 0 ]; then
  [ "$KIND" != postgres ] || [ "$facts" -ne 2 ] || refuse "a database name is not one this script can check"
  [ "$MODE" = rollback ] || refuse "$NAME does not answer"
  log "WARNING: $NAME does not answer, so the data cannot be compared after going back"
  : >"$TMP_DIR/before"
fi
if [ "$KIND" = redis ] && [ "$MODE" = update ]; then
  grep -qE '^save	.+' "$TMP_DIR/before" || grep -q '^appendonly	yes' "$TMP_DIR/before" ||
    refuse "Redis has no persistence, so a restart would lose its data"
fi

# Compared with itself: an index that is invalid or a collation that no longer matches BEFORE the update.
if [ "$MODE" = update ]; then
  compare_facts "$TMP_DIR/before" "$TMP_DIR/before" || refuse "$NAME already has the fault above; repair it first"
fi

# RabbitMQ goes back to the copy, so the restored broker is compared with what it held before the update, not with the
# newer one (which may know feature flags the older one does not).
FACTS_COPY="$CLAW_UPDATE_STATE_DIR/$SERVICE.facts"
if [ "$KIND" = rabbitmq ]; then
  if [ "$MODE" = update ]; then
    cp "$TMP_DIR/before" "$FACTS_COPY" || die "cannot write $FACTS_COPY"
  elif [ -r "$FACTS_COPY" ]; then
    cp "$FACTS_COPY" "$TMP_DIR/before"
  fi
fi

[[ "$RUNNING_HOSTNAME" =~ ^[A-Za-z0-9_.-]+$ ]] || refuse "unexpected host name on $NAME"
volumes_before="$(volumes_of "$NAME")"
networks_before="$(networks_of "$NAME")"
# On another volume the store would start empty. A volume without a name of its own (64 hex digits) is kept by compose.
declared="$(declared_volumes)" || refuse "the volumes of $SERVICE cannot be read from the compose file"
while IFS= read -r mounted; do
  [ -n "$mounted" ] && [[ ! "$mounted" =~ =[0-9a-f]{64}$ ]] || continue
  grep -qxF "$mounted" <<<"$declared" || refuse "$NAME uses the volume $mounted and the compose file gives it another one"
done <<<"$volumes_before"

if [ "$MODE" = update ]; then
  docker tag "$RUNNING_IMAGE" "$PREVIOUS_TAG" || die "cannot keep the old image"
  digest="$(docker image inspect -f '{{range .RepoDigests}}{{println .}}{{end}}' "$RUNNING_IMAGE" | head -n 1)"
  old_vector=""
  [ "$KIND" != postgres ] || old_vector="$(pg_query "$NAME" template1 \
    "SELECT default_version FROM pg_available_extensions WHERE name = 'vector'")" || old_vector=""
  printf 'OLD_VERSION=%s\nOLD_DIGEST=%s\nOLD_VECTOR=%s\n' "$RUNNING_VERSION" "$digest" "$old_vector" >"$STATE_FILE"
fi
cp "$TMP_DIR/before" "$LAST_FACTS" || die "cannot write $LAST_FACTS"

# A RabbitMQ node is named after its host name, and its queues live in a folder with that name. A recreated container
# gets a new random one, so the broker would start EMPTY: the old name is carried over.
{
  printf 'services:\n  %s:\n' "$SERVICE"
  [ "$MODE" != rollback ] || printf '    image: %s\n' "$TARGET_REF"
  [ "$KIND" != rabbitmq ] || printf "    hostname: '%s'\n" "$RUNNING_HOSTNAME"
  [ "$MODE" = rollback ] || [ "$KIND" = rabbitmq ] || printf '    image: %s\n' "$TARGET_REF"
} >"$OVERRIDE_FILE"

# --------------------------------------------------------------------------- the swap

started="$(date +%s)"
log "stopping $NAME"
set_result open || die "cannot write $STATE_FILE"
SWAP=unchanged
docker stop -t "$CLAW_UPDATE_STOP_TIMEOUT_SECONDS" "$NAME" >/dev/null || fail "could not stop $NAME"
if [ "$KIND" = rabbitmq ]; then
  # The data folder of the stopped broker, kept beside the state (root only: it holds password hashes).
  copy="$DATA_COPY"
  # A new name every time: a second try after a failed one must not replace the newest data with a half-restored folder.
  [ "$MODE" != rollback ] || copy="$DATA_COPY.before-rollback.$(date -u +%Y%m%dT%H%M%SZ).$$"
  if ! { docker cp "$NAME:$DATA_PATH/." - >"$copy.part" && tar -tf - <"$copy.part" >"$TMP_DIR/copied" &&
    grep -q 'mnesia/' "$TMP_DIR/copied" && mv "$copy.part" "$copy"; }; then
    rm -f "$copy.part"
    die "could not copy the data of $NAME"
  fi
  if [ "$MODE" = rollback ]; then
    volume="$(sed -n "s#^$DATA_PATH=##p" <<<"$volumes_before")"
    [ -n "$volume" ] || fail "$NAME has no volume at $DATA_PATH"
    SWAP=""
    # On the server root writes the volume's folder directly: the security watchdog reports a helper container as a
    # high alert. The helper is only for a machine where the folder is not reachable (Docker Desktop).
    folder="$(docker volume inspect -f '{{.Mountpoint}}' "$volume" 2>/dev/null || true)"
    if [ -n "$folder" ] && [ -d "$folder" ] && [ -w "$folder" ]; then
      find "$folder" -mindepth 1 -delete && tar --numeric-owner -xpf - -C "$folder" <"$DATA_COPY"
    else
      docker run --rm -i --name "claw-backup-helper-$$" --network none --user 0 -v "$volume:$DATA_PATH" --entrypoint sh \
        "$TARGET_IMAGE" -c "find $DATA_PATH -mindepth 1 -delete && tar -xpf - -C $DATA_PATH" <"$DATA_COPY"
    fi ||
      fail "the copy could not be put back; $NAME is stopped, the copies are in $CLAW_UPDATE_STATE_DIR"
  fi
fi
# Made first and started only when it really has the same volume: the services would write into an empty store.
compose -f "$OVERRIDE_FILE" up --no-start --no-deps --pull never "$SERVICE" || fail "$NAME could not be recreated"
SWAP=""
[ "$(volumes_of "$NAME")" = "$volumes_before" ] ||
  fail "the compose file does not give $NAME the same volume as before; it was not started. Correct the file first"
SWAP=checked
docker start "$NAME" >/dev/null || fail "$NAME could not be started"
SWAP=""
health=""
while :; do
  health="$(inspect '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$NAME" 2>/dev/null || true)"
  case "$health" in healthy | running) break ;; esac
  [ $(($(date +%s) - started)) -lt "$HEALTH_TIMEOUT" ] ||
    fail "$NAME is not healthy after $HEALTH_TIMEOUT seconds (${health:-missing}); read: docker logs $NAME"
  sleep 1
done
log "$NAME is healthy; down for $(($(date +%s) - started)) seconds"

[ "$(inspect '{{.Image}}' "$NAME")" = "$TARGET_IMAGE" ] || fail "$NAME does not run $TARGET_REF"
lost="$(comm -23 <(printf '%s\n' "$networks_before") <(networks_of "$NAME"))"
[ -z "$lost" ] || fail "$NAME lost the network(s): $lost"
store_facts "$KIND" "$NAME" >"$TMP_DIR/after" || fail "$NAME does not answer after the update"
compare_facts "$TMP_DIR/before" "$TMP_DIR/after" || fail "the data checks failed"
set_result passed

log "DONE: $SERVICE $RUNNING_VERSION -> $TARGET_VERSION, data checks passed"
[ "$MODE" = rollback ] && exit 0
log "$WAY_BACK"
if [ "$KIND" = postgres ] && awk -F'\t' '/^vector / { split($2, v, " "); if (v[1] != v[2]) f = 1 } END { exit !f }' "$TMP_DIR/after"; then
  log "next, once the services are fine: sudo bash scripts/ops/update-datastore.sh $SERVICE --extensions --apply"
fi
