#!/usr/bin/env bash
# A real round trip on MADE-UP data in throwaway containers, inside its own nested Docker daemon:
#   test data -> claw-backup.sh -> zstd -> age -> rclone rcat to a LOCAL remote -> download -> decrypt -> zstd -d
#   -> restore into fresh containers -> compare row counts, document counts, Redis keys, RabbitMQ definitions and
#   file checksums. Also proves that nothing is left on the "server" disk.
#
# ISOLATION. The host daemon only ever gets one container, cbproof-dind-<pid> (docker-in-docker, privileged). Every
# other container, volume and image lives inside it, so the backup and the restore CANNOT see, dump or overwrite a
# real container or volume: the runner mounts the NESTED daemon's socket, never the host's. The proof checks that the
# nested daemon is another, empty one before it creates anything, and refuses on a host that has /etc/claw-backup.
# Usage: bash scripts/backup/restore-proof.sh   (docker with privileged containers, and network)
set -euo pipefail
exec </dev/null

export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -W 2>/dev/null || (cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd))"
PG_IMAGE=pgvector/pgvector:pg16-bookworm
MONGO_IMAGE=mongo:7
REDIS_IMAGE=redis:7-alpine
RABBIT_IMAGE=rabbitmq:3-management-alpine
REDIS_PASSWORD_PROOF="proof-only-redis"
RUNNER_IMAGE=cbproof-runner
RUNNER=cbproof-runner
DIND_IMAGE=docker:27-dind
DIND="cbproof-dind-$$"
# A quote and a space, so the password handling is proven too.
MONGO_PASSWORD="proof only ' quote"

SOURCES=(cbproof-pg-a cbproof-pg-b cbproof-mongo cbproof-mongo-watchdog cbproof-redis cbproof-rabbitmq)

say() { printf '\n=== %s\n' "$*"; }
refuse() { echo "RESTORE PROOF REFUSED: $*" >&2; exit 1; }

# A server with real backups is no place for a proof, however isolated.
for marker in /etc/claw-backup ${CLAW_PROOF_EXTRA_MARKER:-}; do
  [ ! -e "$marker" ] || refuse "$marker exists: this host has real backups. Run the proof on another machine."
done

# The only thing ever removed on the host is this proof's own nested daemon, with everything inside it.
cleanup() { command docker rm -f -v "$DIND" >/dev/null 2>&1 || true; }
trap cleanup EXIT

say "a nested Docker daemon of its own ($DIND)"
host_id="$(command docker info -f '{{.ID}}')" || refuse "cannot reach docker"
command docker run -d --privileged --name "$DIND" -e DOCKER_TLS_CERTDIR= \
  -v "$REPO/scripts/backup:/repo/scripts/backup:ro" -v "$REPO/infra/backup:/repo/infra/backup:ro" \
  -v "$REPO/package.json:/repo/package.json:ro" \
  "$DIND_IMAGE" dockerd --host=unix:///var/run/docker.sock >/dev/null || refuse "cannot start the nested daemon"

# From here on, EVERY docker command goes to the nested daemon.
docker() { command docker exec -i "$DIND" docker "$@"; }

for _ in $(seq 1 90); do
  docker info >/dev/null 2>&1 && break
  sleep 1
done
inner_id="$(docker info -f '{{.ID}}')" || refuse "the nested daemon did not start"
[ -n "$host_id" ] && [ -n "$inner_id" ] && [ "$host_id" != "$inner_id" ] ||
  refuse "isolation not proven: the nested daemon is not a different daemon"
existing="$(docker ps -aq)$(docker volume ls -q)" || refuse "cannot list the nested daemon"
[ -z "$existing" ] || refuse "isolation not proven: the nested daemon is not empty"

# Images the host already has are copied in; anything missing is pulled by the nested daemon on first use.
for image in "$PG_IMAGE" "$MONGO_IMAGE" "$REDIS_IMAGE" "$RABBIT_IMAGE" ubuntu:24.04; do
  if command docker image inspect "$image" >/dev/null 2>&1; then
    command docker save "$image" | command docker exec -i "$DIND" docker load -q >/dev/null 2>&1 || true
  fi
done

start_pg() { # $1 = name, $2 = database
  docker run -d --name "$1" -e POSTGRES_USER=claw -e POSTGRES_PASSWORD=proof-only -e "POSTGRES_DB=$2" "$PG_IMAGE" >/dev/null
}
start_mongo() {
  docker run -d --name "$1" -e MONGO_INITDB_ROOT_USERNAME=claw -e "MONGO_INITDB_ROOT_PASSWORD=$MONGO_PASSWORD" "$MONGO_IMAGE" >/dev/null
}
start_redis() {
  docker run -d --name "$1" -e "REDIS_PASSWORD=$REDIS_PASSWORD_PROOF" "$REDIS_IMAGE" \
    redis-server --requirepass "$REDIS_PASSWORD_PROOF" >/dev/null
}
start_rabbit() { docker run -d --name "$1" --hostname "$1" "$RABBIT_IMAGE" >/dev/null; }
redis_in() { local c="$1"; shift; docker exec "$c" redis-cli -a "$REDIS_PASSWORD_PROOF" --no-auth-warning "$@"; }
psql_in() { docker exec -i "$1" psql -q -v ON_ERROR_STOP=1 -U claw -d "$2" -At; }
mongo_in() { # $1 = container, $2 = script
  docker exec -e "P=$MONGO_PASSWORD" "$1" mongosh --quiet --norc --eval "db.getSiblingDB('admin').auth('claw', process.env.P); $2"
}
wait_ready() {
  local name
  for name in "$@"; do
    for _ in $(seq 1 240); do
      case "$name" in
        # The image restarts Postgres once after init: only the TCP listener means it is final.
        *pg*) docker exec "$name" pg_isready -q -h 127.0.0.1 -U claw 2>/dev/null && continue 2 ;;
        *redis*) redis_in "$name" ping 2>/dev/null | grep -q PONG && continue 2 ;;
        *rabbitmq*) docker exec "$name" rabbitmq-diagnostics -q check_running >/dev/null 2>&1 && continue 2 ;;
        *) mongo_in "$name" "db.runCommand({ping:1})" 2>/dev/null | grep -q 'ok: 1' && continue 2 ;;
      esac
      sleep 1
    done
    echo "$name did not become ready" >&2
    return 1
  done
}

say "runner image (docker CLI, age, the pinned rclone)"
version="$(sed -n 's/^RCLONE_VERSION=//p' "$REPO/infra/backup/install-backup.sh")"
sha="$(sed -n 's/^RCLONE_SHA256_AMD64=//p' "$REPO/infra/backup/install-backup.sh")"
docker build -q -t "$RUNNER_IMAGE" - <<EOF >/dev/null
FROM ubuntu:24.04
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io age zstd curl unzip ca-certificates >/dev/null
RUN curl -fsSL -o /tmp/r.zip https://downloads.rclone.org/v$version/rclone-v$version-linux-amd64.zip \
 && echo "$sha  /tmp/r.zip" | sha256sum -c - \
 && unzip -q /tmp/r.zip -d /tmp && install -D -m 0755 /tmp/rclone-v$version-linux-amd64/rclone /opt/claw-backup/bin/rclone
EOF

say "source containers with test data"
start_pg cbproof-pg-a claw_auth
start_pg cbproof-pg-b claw_chat
start_mongo cbproof-mongo
start_mongo cbproof-mongo-watchdog
start_redis cbproof-redis
start_rabbit cbproof-rabbitmq
wait_ready "${SOURCES[@]}"
redis_in cbproof-redis set proof:key "redis proof value" >/dev/null
docker exec cbproof-rabbitmq rabbitmqctl -q add_vhost proof-vhost >/dev/null
psql_in cbproof-pg-a claw_auth <<'SQL'
CREATE EXTENSION vector;
CREATE TABLE users (id serial PRIMARY KEY, email text, embedding vector(3));
INSERT INTO users (email, embedding) SELECT 'user' || g || '@example.invalid', '[1,2,3]' FROM generate_series(1, 1234) g;
CREATE ROLE watchdog_monitor LOGIN;
GRANT SELECT ON users TO watchdog_monitor;
SQL
psql_in cbproof-pg-b claw_chat <<'SQL'
CREATE TABLE messages (id serial PRIMARY KEY, body text);
INSERT INTO messages (body) SELECT repeat(md5(g::text), 4) FROM generate_series(1, 5678) g;
CREATE DATABASE claw_second;
\c claw_second
CREATE TABLE notes (id serial PRIMARY KEY);
INSERT INTO notes SELECT FROM generate_series(1, 42);
SQL
mongo_in cbproof-mongo "
  db.getSiblingDB('claw_audit').usage_ledger.insertMany(Array.from({length: 500}, (_, i) => ({ n: i, cost: i * 3 })));
  db.getSiblingDB('claw_server_logs').server_logs.insertMany(Array.from({length: 100}, (_, i) => ({ n: i })));
  db.getSiblingDB('admin').createUser({ user: 'watchdog_monitor', pwd: 'proof-only', roles: ['clusterMonitor'] });
" >/dev/null
mongo_in cbproof-mongo-watchdog "
  db.getSiblingDB('claw_security_watchdog').watchdog_events.insertMany(Array.from({length: 321}, (_, i) => ({ n: i })));
" >/dev/null
for key in file-storage-data watchdog-archive-data; do
  docker volume create --label com.docker.compose.project=cbproof --label "com.docker.compose.volume=$key" "cbproof_$key" >/dev/null
done
docker run --rm -v cbproof_file-storage-data:/data --entrypoint sh "$PG_IMAGE" -c '
  mkdir -p "/data/user one" && head -c 3000000 /dev/urandom >/data/blob.bin && echo hello >"/data/user one/note with space.txt" && chown -R 1001:1001 /data'
# The watchdog's "offsite" archive as it writes it: <collection>/<collection>-<ms>-<sha>.jsonl.gz, owned by uid 1001
# (apps/claw-security-watchdog/src/retention/offsite-archiver.ts, mounted at /var/lib/watchdog/archive).
docker run --rm -v cbproof_watchdog-archive-data:/data --entrypoint sh "$PG_IMAGE" -c '
  mkdir -p /data/watchdog_events &&
  echo "{\"summary\":\"archived-batch\"}" | gzip >/data/watchdog_events/watchdog_events-1700000000000-0123456789ab.jsonl.gz &&
  chown -R 1001:1001 /data'

# Deep research: the REAL schemas of both services (their migrations, in order) with made-up jobs and money. Money
# lives in auth (wallet, ledger, admission), the job, its call ledger and the report live in research.
say "deep research data: real migrations, made-up rows"
research_db=claw_research
money_db=claw_auth_money
for spec in "$research_db|claw-research-service" "$money_db|claw-auth-service"; do
  IFS='|' read -r db service <<<"$spec"
  echo "CREATE DATABASE $db" | psql_in cbproof-pg-a postgres
  applied=0
  for migration in "$REPO/apps/$service/prisma/migrations/app"/*/ops.json; do
    [ -f "$migration" ] || continue
    node "$REPO/tools/prisma/ops-to-sql.mjs" "$migration" | psql_in cbproof-pg-a "$db" >/dev/null ||
      { echo "migration failed: $migration" >&2; exit 1; }
    applied=$((applied + 1))
  done
  echo "$service: $applied migrations applied to $db"
done
psql_in cbproof-pg-a "$research_db" <<'SQL'
INSERT INTO research_jobs (id, "userId", "runId", topic, "maxQueries", "maxPages", "maxMinutes", "planState",
  "expiresAt", "updatedAt", status, billing, "requestKey", "costMicroUsd", "heldMicroUsd", "reportMarkdown",
  "deletedAt", "settledAt", "finishedAt")
SELECT 'proof-job-' || g, 'proof-user-' || (g % 7), 'proof-run-' || g, 'made up topic ' || g, 10, 10, 10, '{}',
  now() + interval '1 day', now(),
  (CASE WHEN g % 10 = 0 THEN 'RUNNING' ELSE 'COMPLETED' END)::"ResearchJobStatus", 'PAID', 'proof-key-' || g,
  g * 1000, CASE WHEN g % 10 = 0 THEN 500 ELSE 0 END,
  CASE WHEN g % 9 = 0 THEN NULL ELSE 'made up report ' || md5(g::text) END,
  CASE WHEN g % 9 = 0 THEN now() END,
  CASE WHEN g % 10 <> 0 AND g % 4 <> 0 THEN now() END,
  CASE WHEN g % 10 <> 0 THEN now() END
FROM generate_series(1, 200) g;
INSERT INTO research_job_charges (id, "jobId", "operationId", status, "maxMicroUsd", "costMicroUsd")
SELECT 'proof-charge-' || g, 'proof-job-' || g, 'op-1',
  (CASE WHEN g % 10 = 0 THEN 'HELD' ELSE 'SETTLED' END)::"ResearchChargeStatus", 2000,
  CASE WHEN g % 10 = 0 THEN NULL ELSE 1000 END
FROM generate_series(1, 200) g;
INSERT INTO research_job_sources (id, "jobId", url, "canonicalKey", host, snippet, query)
SELECT 'proof-source-' || g, 'proof-job-' || g, 'https://example.invalid/' || g, 'example.invalid/' || g,
  'example.invalid', 'made up snippet', 'made up query'
FROM generate_series(1, 200) g;
SQL
psql_in cbproof-pg-a "$money_db" <<'SQL'
INSERT INTO users (id, email, username, password_hash, updated_at)
SELECT 'proof-user-' || g, 'user' || g || '@example.invalid', 'proof-user-' || g, 'made up, not a hash', now()
FROM generate_series(0, 6) g;
INSERT INTO user_credit_wallets (id, user_id, grant_micro_usd, period_key, grant_resets_at, updated_at)
SELECT 'proof-wallet-' || g, 'proof-user-' || g, g * 1000000, '2026-12', now() + interval '1 day', now()
FROM generate_series(0, 6) g;
INSERT INTO credit_ledger_entries (id, user_id, wallet_id, kind, amount_micro_usd, balance_after_micro_usd)
SELECT 'proof-entry-' || g, 'proof-user-' || (g % 7), 'proof-wallet-' || (g % 7),
  (enum_range(NULL::"CreditLedgerKind"))[1], g, g * 2
FROM generate_series(1, 300) g;
INSERT INTO deep_research_admissions (id, user_id, request_id, billing, state, period_key, price_micro_usd,
  charged_micro_usd)
SELECT 'proof-admission-' || g, 'proof-user-' || (g % 7), 'proof-key-' || g,
  (enum_range(NULL::"DeepResearchAdmissionBilling"))[1], (enum_range(NULL::"DeepResearchAdmissionState"))[1],
  '2026-12', 1000000, 1000000
FROM generate_series(1, 200) g;
SQL

say "runner: keys, local rclone remote, config"
# The volumes folder is mounted so volumes are read directly, as root does on the server. Socket, volumes and /repo are
# the NESTED daemon's: this runner has no way to the host.
docker run -d --name "$RUNNER" -v /var/run/docker.sock:/var/run/docker.sock -v /var/lib/docker/volumes:/var/lib/docker/volumes:ro \
  -v /repo:/repo:ro "$RUNNER_IMAGE" sleep 3600 >/dev/null
in_runner() { docker exec -e CLAW_BACKUP_CONF=/proof/backup.env "$RUNNER" bash -c "$1"; }
in_runner '
  set -e
  mkdir -p /proof/owner-pc /proof/remote
  age-keygen -o /proof/owner-pc/key.txt 2>/dev/null
  age-keygen -y /proof/owner-pc/key.txt >/proof/recipient.txt
  printf "[local]\ntype = local\n" >/proof/rclone.conf
  printf "DOMAIN=proof.invalid\nENCRYPTION_KEY=proof-only-value\n" >/proof/server.env
  cat >/proof/backup.env <<CONF
CLAW_BACKUP_STATE_DIR=/proof/state
CLAW_BACKUP_HOST_ID_FILE=/proof/host-id
CLAW_BACKUP_RECIPIENTS=/proof/recipient.txt
CLAW_BACKUP_RCLONE_CONF=/proof/rclone.conf
CLAW_BACKUP_REMOTE=local:/proof/remote
CLAW_BACKUP_ENV_FILE=/proof/server.env
CLAW_BACKUP_COMPOSE_PROJECT=cbproof
CLAW_BACKUP_CONTAINER_FILTER=^cbproof-
CLAW_BACKUP_REPO=/repo
CLAW_BACKUP_MIN_FREE_MB=100
CONF'

say "1. backup"
in_runner 'bash /repo/scripts/backup/claw-backup.sh'
in_runner 'cat /proof/state/status.json; bash /repo/scripts/backup/claw-backup-check.sh'
say "what reached the remote (ciphertext only)"
in_runner 'cd /proof/remote && ls -l */ && head -c 21 */env.zst.age && echo'
in_runner '! grep -rl "proof-only-value\|archived-batch\|@example.invalid\|redis proof value" /proof/remote /proof/state' &&
  echo "no plaintext marker found in the remote or on the server disk"
in_runner '[ -z "$(find /proof/state /var/backups /tmp -name "*.age" 2>/dev/null)" ]' &&
  echo "no backup file is left on the server disk"

say "2. download and verify"
recovery_started=$SECONDS
in_runner 'bash /repo/scripts/backup/claw-restore.sh fetch latest /proof/download'
in_runner 'bash /repo/scripts/backup/claw-restore.sh verify /proof/download --identity /proof/owner-pc/key.txt'

say "3. restore into FRESH containers"
start_pg cbrestore-cbproof-pg-a postgres
start_pg cbrestore-cbproof-pg-b postgres
start_mongo cbrestore-cbproof-mongo
start_mongo cbrestore-cbproof-mongo-watchdog
start_redis cbrestore-cbproof-redis
start_rabbit cbrestore-cbproof-rabbitmq
wait_ready cbrestore-cbproof-pg-a cbrestore-cbproof-pg-b cbrestore-cbproof-mongo cbrestore-cbproof-mongo-watchdog \
  cbrestore-cbproof-redis cbrestore-cbproof-rabbitmq
restore='bash /repo/scripts/backup/claw-restore.sh restore /proof/download --identity /proof/owner-pc/key.txt'
# Without a confirmation nothing is written: the fresh containers must stay empty (exit 3).
refused=0
in_runner "$restore --prefix cbrestore-" >/dev/null 2>&1 || refused=$?
untouched="$(echo "SELECT count(*) FROM pg_database WHERE datname LIKE 'claw%'" | psql_in cbrestore-cbproof-pg-a postgres)"
[ "$refused" = 3 ] && [ "$untouched" = 0 ] || { echo "MISMATCH  an unconfirmed restore wrote something (exit $refused)"; exit 1; }
echo "MATCH     an unconfirmed restore writes nothing (exit 3)"
confirm=""
for target in "${SOURCES[@]}"; do confirm+=" --confirm-overwrite cbrestore-$target"; done
confirm+=" --confirm-overwrite cbrestore-file-storage-data --confirm-overwrite cbrestore-watchdog-archive-data"
in_runner "$restore --prefix cbrestore- --env-out /proof/restored.env $confirm"

echo "recovery time (download, verify, restore of every store): $((SECONDS - recovery_started)) s"

say "4. compare source and restored"
failures=0
compare() { # $1 = label, $2 = source value, $3 = restored value
  if [ -n "$2" ] && [ "$2" = "$3" ]; then
    printf 'MATCH     %-34s %s\n' "$1" "$2"
  else
    printf 'MISMATCH  %-34s source=%s restored=%s\n' "$1" "$2" "$3"
    failures=$((failures + 1))
  fi
}
pg_value() { echo "$3" | psql_in "$1" "$2"; }
for spec in \
  "cbproof-pg-a|claw_auth|SELECT count(*) || ' rows ' || md5(string_agg(u::text, ',' ORDER BY id)) FROM users u" \
  "cbproof-pg-b|claw_chat|SELECT count(*) || ' rows ' || md5(string_agg(m::text, ',' ORDER BY id)) FROM messages m" \
  "cbproof-pg-b|claw_second|SELECT count(*) || ' rows' FROM notes" \
  "cbproof-pg-a|claw_auth|SELECT 'grant ' || has_table_privilege('watchdog_monitor', 'users', 'SELECT')"; do
  IFS='|' read -r c db query <<<"$spec"
  compare "$c/$db" "$(pg_value "$c" "$db" "$query")" "$(pg_value "cbrestore-$c" "$db" "$query")"
done
mongo_compare() { # $1 = label, $2 = container, $3 = script
  compare "$1" "$(mongo_in "$2" "$3")" "$(mongo_in "cbrestore-$2" "$3")"
}
mongo_compare "mongo usage_ledger" cbproof-mongo \
  "const c = db.getSiblingDB('claw_audit').usage_ledger; print(c.countDocuments() + ' docs, cost sum ' + c.aggregate([{\$group: {_id: null, s: {\$sum: '\$cost'}}}]).toArray()[0].s)"
mongo_compare "mongo watchdog_events" cbproof-mongo-watchdog \
  "print(db.getSiblingDB('claw_security_watchdog').watchdog_events.countDocuments() + ' docs')"
mongo_compare "mongo monitor user" cbproof-mongo \
  "print(db.getSiblingDB('admin').getUser('watchdog_monitor') ? 'present' : 'missing')"
mongo_compare "mongo server_logs included" cbproof-mongo \
  "print(db.getSiblingDB('claw_server_logs').server_logs.countDocuments() + ' docs')"
wait_ready cbrestore-cbproof-redis
compare "redis key" "$(redis_in cbproof-redis get proof:key)" "$(redis_in cbrestore-cbproof-redis get proof:key)"
rabbit_vhosts() { docker exec "$1" rabbitmqctl -q list_vhosts --no-table-headers | sort | tr '\n' ' '; }
compare "rabbitmq vhosts" "$(rabbit_vhosts cbproof-rabbitmq)" "$(rabbit_vhosts cbrestore-cbproof-rabbitmq)"
checksums() {
  docker run --rm -v "$1:/data:ro" --entrypoint sh "$PG_IMAGE" -c \
    'cd /data && find . -type f -print0 | sort -z | xargs -0 sha256sum && find . -print0 | sort -z | xargs -0 stat -c "%u:%g %n"' |
    sha256sum | cut -c1-32
}
compare "file-storage files+owner" "$(checksums cbproof_file-storage-data)" "$(checksums cbrestore-file-storage-data)"
compare "watchdog archive files+owner" "$(checksums cbproof_watchdog-archive-data)" "$(checksums cbrestore-watchdog-archive-data)"
archived_record() {
  docker run --rm -v "$1:/data:ro" --entrypoint sh "$PG_IMAGE" -c 'zcat /data/watchdog_events/*.jsonl.gz'
}
compare "watchdog archived record" "$(archived_record cbproof_watchdog-archive-data)" \
  "$(archived_record cbrestore-watchdog-archive-data)"
# Deep research: every row of jobs, call ledger, sources and money, then the facts that matter after a restore.
table_sum() { pg_value "$1" "$2" "SELECT count(*) || ' rows ' || md5(coalesce(string_agg(t::text, ',' ORDER BY id), '')) FROM $3 t"; }
for spec in "$research_db|research_jobs" "$research_db|research_job_charges" "$research_db|research_job_sources" \
  "$money_db|deep_research_admissions" "$money_db|user_credit_wallets" "$money_db|credit_ledger_entries"; do
  IFS='|' read -r db table <<<"$spec"
  compare "$table" "$(table_sum cbproof-pg-a "$db" "$table")" "$(table_sum cbrestore-cbproof-pg-a "$db" "$table")"
done
deleted_reports='SELECT count(*) || $$ deleted, $$ || count("reportMarkdown") || $$ with a report$$ FROM research_jobs WHERE "deletedAt" IS NOT NULL'
compare "deleted reports stay gone" "$(pg_value cbproof-pg-a "$research_db" "$deleted_reports")" \
  "$(pg_value cbrestore-cbproof-pg-a "$research_db" "$deleted_reports")"
# What an operator reconciles BEFORE dispatch is reopened: unsettled jobs, calls still held, money held.
reconcile='SELECT (SELECT count(*) FROM research_jobs WHERE "settledAt" IS NULL) || $$ unsettled jobs, $$ ||
  (SELECT count(*) FROM research_job_charges WHERE status IN ($$HELD$$, $$UNKNOWN$$)) || $$ open calls, $$ ||
  (SELECT sum("heldMicroUsd") FROM research_jobs) || $$ micro-USD held$$'
compare "reconciliation list" "$(pg_value cbproof-pg-a "$research_db" "$reconcile")" \
  "$(pg_value cbrestore-cbproof-pg-a "$research_db" "$reconcile")"
# Both halves of the watchdog's history must be OFF the server, not only in its local run folder.
for file in volume__watchdog-archive-data.tar.zst.age \
  mongo__cbproof-mongo-watchdog__db__claw_security_watchdog.archive.zst.age; do
  compare "on the remote: ${file%%__*} watchdog" "$file" "$(in_runner "cd /proof/remote/* && ls $file")"
done
compare "server .env" "$(in_runner 'sha256sum </proof/server.env')" "$(in_runner 'sha256sum </proof/restored.env')"

say "4b. disaster path: lose data on the ORIGINAL (throwaway) container, restore over it"
echo "DELETE FROM users;" | psql_in cbproof-pg-a claw_auth
in_runner "$restore --overwrite-live --only 'pg__cbproof-pg-a__*' --confirm-overwrite cbproof-pg-a"
compare "rows back after --overwrite-live" "1234" "$(pg_value cbproof-pg-a claw_auth 'SELECT count(*) FROM users')"
if in_runner "$restore --prefix nothing- --only 'pg__*' --confirm-overwrite nothing-cbproof-pg-a --confirm-overwrite nothing-cbproof-pg-b" >/dev/null 2>&1; then
  echo "MISMATCH  a restore with no target containers reported success"
  failures=$((failures + 1))
else
  echo "MATCH     a restore with no target containers fails"
fi
say "wrong key must not decrypt"
if in_runner 'age-keygen -o /proof/other.txt 2>/dev/null; bash /repo/scripts/backup/claw-restore.sh verify /proof/download --identity /proof/other.txt' >/dev/null 2>&1; then
  echo "MISMATCH  another key decrypted the backup"
  failures=$((failures + 1))
else
  echo "MATCH     another key cannot decrypt"
fi

# Runs are named by minute, release and kind: these get their own release so the failure tested is the intended one.
say "5. a stopped database must fail the run loudly"
docker stop cbproof-pg-b >/dev/null
if in_runner 'bash /repo/scripts/backup/claw-backup.sh --release v0.0.5'; then
  echo "MISMATCH  the run succeeded with a stopped database"
  failures=$((failures + 1))
else
  echo "MATCH     the run failed, as it must"
fi
say "6. a removed database must fail the run loudly"
docker rm -f -v cbproof-pg-b >/dev/null
if in_runner 'bash /repo/scripts/backup/claw-backup.sh --release v0.0.6'; then
  echo "MISMATCH  the run succeeded although a database disappeared"
  failures=$((failures + 1))
else
  echo "MATCH     the run failed, as it must"
fi
say "7. a 30-hour-old last success must fail the check"
if in_runner 'echo $(($(date +%s) - 108000)) >/proof/state/last-success; bash /repo/scripts/backup/claw-backup-check.sh'; then
  echo "MISMATCH  the check passed"
  failures=$((failures + 1))
else
  echo "MATCH     the check failed, as it must"
fi

say "result"
[ "$failures" -eq 0 ] || { echo "RESTORE PROOF FAILED: $failures mismatch(es)"; exit 1; }
echo "RESTORE PROOF PASSED"
