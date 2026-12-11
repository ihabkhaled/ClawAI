#!/usr/bin/env bash
# A real round trip on throwaway containers, safe to run on any machine with docker:
#   test data -> claw-backup.sh -> age encryption -> rclone upload to a LOCAL remote -> download -> decrypt
#   -> restore into fresh containers -> compare row counts, document counts and file checksums.
# Everything it creates is named cbproof* / cbrestore* and removed at the end. It touches nothing else: the backup
# is limited to containers matching ^cbproof- and to the compose project "cbproof".
# Usage: bash scripts/backup/restore-proof.sh   (needs network once, to build the runner image)
set -euo pipefail

export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL='*'

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -W 2>/dev/null || (cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd))"
PG_IMAGE=pgvector/pgvector:pg16
MONGO_IMAGE=mongo:7
RUNNER_IMAGE=cbproof-runner
RUNNER=cbproof_runner
# A quote and a space, so the password handling is proven too.
MONGO_PASSWORD="proof only ' quote"

SOURCES=(cbproof-pg-a cbproof-pg-b cbproof-mongo cbproof-mongo-watchdog)
VOLUMES=(cbproof_file-storage-data cbproof_watchdog-archive-data cbrestore-file-storage-data cbrestore-watchdog-archive-data)

say() { printf '\n=== %s\n' "$*"; }
cleanup() {
  local name
  for name in "${SOURCES[@]}"; do docker rm -f -v "$name" "cbrestore-$name" >/dev/null 2>&1 || true; done
  docker rm -f -v "$RUNNER" >/dev/null 2>&1 || true
  docker volume rm "${VOLUMES[@]}" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

start_pg() { # $1 = name, $2 = database
  docker run -d --name "$1" -e POSTGRES_USER=claw -e POSTGRES_PASSWORD=proof-only -e "POSTGRES_DB=$2" "$PG_IMAGE" >/dev/null
}
start_mongo() {
  docker run -d --name "$1" -e MONGO_INITDB_ROOT_USERNAME=claw -e "MONGO_INITDB_ROOT_PASSWORD=$MONGO_PASSWORD" "$MONGO_IMAGE" >/dev/null
}
psql_in() { docker exec -i "$1" psql -q -v ON_ERROR_STOP=1 -U claw -d "$2" -At; }
mongo_in() { # $1 = container, $2 = script
  docker exec -e "P=$MONGO_PASSWORD" "$1" mongosh --quiet --norc --eval "db.getSiblingDB('admin').auth('claw', process.env.P); $2"
}
wait_ready() {
  local name
  for name in "$@"; do
    for _ in $(seq 1 90); do
      case "$name" in
        # The image restarts Postgres once after init: only the TCP listener means it is final.
        *pg*) docker exec "$name" pg_isready -q -h 127.0.0.1 -U claw 2>/dev/null && continue 2 ;;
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
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io age curl unzip ca-certificates >/dev/null
RUN curl -fsSL -o /tmp/r.zip https://downloads.rclone.org/v$version/rclone-v$version-linux-amd64.zip \
 && echo "$sha  /tmp/r.zip" | sha256sum -c - \
 && unzip -q /tmp/r.zip -d /tmp && install -D -m 0755 /tmp/rclone-v$version-linux-amd64/rclone /opt/claw-backup/bin/rclone
EOF

say "source containers with test data"
start_pg cbproof-pg-a claw_auth
start_pg cbproof-pg-b claw_chat
start_mongo cbproof-mongo
start_mongo cbproof-mongo-watchdog
wait_ready "${SOURCES[@]}"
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

say "runner: keys, local rclone remote, config"
# The volumes folder is mounted so volumes are read directly, as root does on the server.
docker run -d --name "$RUNNER" -v /var/run/docker.sock:/var/run/docker.sock -v /var/lib/docker/volumes:/var/lib/docker/volumes:ro \
  -v "$REPO:/repo:ro" "$RUNNER_IMAGE" sleep 3600 >/dev/null
in_runner() { docker exec -e CLAW_BACKUP_CONF=/proof/backup.env "$RUNNER" bash -c "$1"; }
in_runner '
  set -e
  mkdir -p /proof/owner-pc /proof/remote
  age-keygen -o /proof/owner-pc/key.txt 2>/dev/null
  age-keygen -y /proof/owner-pc/key.txt >/proof/recipient.txt
  printf "[local]\ntype = local\n" >/proof/rclone.conf
  printf "DOMAIN=proof.invalid\nENCRYPTION_KEY=proof-only-value\n" >/proof/server.env
  cat >/proof/backup.env <<CONF
CLAW_BACKUP_DIR=/proof/server-disk
CLAW_BACKUP_STATE_DIR=/proof/state
CLAW_BACKUP_RECIPIENTS=/proof/recipient.txt
CLAW_BACKUP_RCLONE_CONF=/proof/rclone.conf
CLAW_BACKUP_REMOTE=local:/proof/remote
CLAW_BACKUP_ENV_FILE=/proof/server.env
CLAW_BACKUP_COMPOSE_PROJECT=cbproof
CLAW_BACKUP_CONTAINER_FILTER=^cbproof-
CLAW_BACKUP_MIN_FREE_GB=1
CONF'

say "1. backup"
in_runner 'bash /repo/scripts/backup/claw-backup.sh'
in_runner 'cat /proof/state/status.json; bash /repo/scripts/backup/claw-backup-check.sh'
say "what reached the remote (ciphertext only)"
in_runner 'cd /proof/remote && ls -l */ && head -c 21 */env.age && echo'
in_runner '! grep -rl "proof-only-value\|archived-batch\|@example.invalid" /proof/remote /proof/server-disk' &&
  echo "no plaintext marker found in the remote or on the server disk"

say "2. download and verify"
in_runner 'bash /repo/scripts/backup/claw-restore.sh fetch latest /proof/download'
in_runner 'bash /repo/scripts/backup/claw-restore.sh verify /proof/download --identity /proof/owner-pc/key.txt'

say "3. restore into FRESH containers"
start_pg cbrestore-cbproof-pg-a postgres
start_pg cbrestore-cbproof-pg-b postgres
start_mongo cbrestore-cbproof-mongo
start_mongo cbrestore-cbproof-mongo-watchdog
wait_ready cbrestore-cbproof-pg-a cbrestore-cbproof-pg-b cbrestore-cbproof-mongo cbrestore-cbproof-mongo-watchdog
in_runner 'bash /repo/scripts/backup/claw-restore.sh restore /proof/download --identity /proof/owner-pc/key.txt --prefix cbrestore- --env-out /proof/restored.env'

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
compare "mongo server_logs excluded" "0" \
  "$(mongo_in cbrestore-cbproof-mongo "print(db.getSiblingDB('claw_server_logs').server_logs.countDocuments())")"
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
# Both halves of the watchdog's history must be OFF the server, not only in its local run folder.
for file in volume__watchdog-archive-data.tar.gz.age \
  mongo__cbproof-mongo-watchdog__db__claw_security_watchdog.archive.gz.age; do
  compare "on the remote: ${file%%__*} watchdog" "$file" "$(in_runner "cd /proof/remote/* && ls $file")"
done
compare "server .env" "$(in_runner 'sha256sum </proof/server.env')" "$(in_runner 'sha256sum </proof/restored.env')"

say "4b. disaster path: lose data on the ORIGINAL container, restore over it"
echo "DELETE FROM users;" | psql_in cbproof-pg-a claw_auth
in_runner 'bash /repo/scripts/backup/claw-restore.sh restore /proof/download --identity /proof/owner-pc/key.txt --overwrite-live --only "pg__cbproof-pg-a__*"'
compare "rows back after --overwrite-live" "1234" "$(pg_value cbproof-pg-a claw_auth 'SELECT count(*) FROM users')"
if in_runner 'bash /repo/scripts/backup/claw-restore.sh restore /proof/download --identity /proof/owner-pc/key.txt --prefix nothing- --only "pg__*"' >/dev/null 2>&1; then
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

say "5. a stopped database must fail the run loudly"
docker stop cbproof-pg-b >/dev/null
if in_runner 'sleep 1; bash /repo/scripts/backup/claw-backup.sh'; then
  echo "MISMATCH  the run succeeded with a stopped database"
  failures=$((failures + 1))
else
  echo "MATCH     the run failed, as it must"
fi
say "6. a removed database must fail the run loudly"
docker rm -f -v cbproof-pg-b >/dev/null
if in_runner 'sleep 1; bash /repo/scripts/backup/claw-backup.sh'; then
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
