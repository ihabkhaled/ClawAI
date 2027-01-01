# Runbook: Database Backup and Recovery

## Overview

**Production is backed up every night, encrypted, to Google Drive, and restored with one script:
[runbook-backups.md](runbook-backups.md). Use that first.** The commands below are manual one-off dumps.

ClawAI uses 13 PostgreSQL databases and 1 MongoDB instance (3 databases). Each service owns its database. This runbook covers backup, restore, and migration rollback procedures.

## PostgreSQL Databases

| Database        | Service   | Contains                          |
| --------------- | --------- | --------------------------------- |
| claw_auth       | auth      | Users, sessions, settings         |
| claw_chat       | chat      | Threads, messages, attachments    |
| claw_connectors | connector | Connectors, models, health events |
| claw_routing    | routing   | Decisions, policies               |
| claw_memory     | memory    | Memory records, context packs     |
| claw_files      | file      | File metadata, chunks             |
| claw_ollama     | ollama    | Local models, pull jobs, catalog  |
| claw_images     | image     | Image generation records          |
| claw_file_gen   | file-gen  | File generation records           |

### Backup a Single Database

```bash
# Identify the postgres container
./scripts/claw.sh status | grep postgres

# Backup using pg_dump
docker exec claw-pg-chat \
  pg_dump -U claw claw_chat > backup_chat_$(date +%Y%m%d_%H%M%S).sql
```

### Backup All PostgreSQL Databases

```bash
#!/bin/bash
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR="./backups/$TIMESTAMP"
mkdir -p "$BACKUP_DIR"

# <container>="<database>:<user>"; the user is `claw` unless .env sets PG_<NAME>_USER
declare -A DBS=(
  ["claw-pg-auth"]="claw_auth:claw"
  ["claw-pg-chat"]="claw_chat:claw"
  ["claw-pg-connector"]="claw_connectors:claw"
  ["claw-pg-routing"]="claw_routing:claw"
  ["claw-pg-memory"]="claw_memory:claw"
  ["claw-pg-files"]="claw_files:claw"
  ["claw-pg-images"]="claw_images:claw"
  ["claw-pg-file-generations"]="claw_file_generations:claw"
  ["claw-pg-workspace"]="claw_workspace:claw"
  ["claw-pg-agent"]="claw_agent:claw"
  ["claw-pg-research"]="claw_research:claw"
  ["claw-pg-payments"]="claw_payments:claw"
  ["claw-pg-thread-generation"]="claw_thread_generation:claw"
  ["claw-pg-threads"]="claw_threads:claw"
  ["claw-pg-plugin"]="claw_plugin:claw"
  ["claw-pg-live"]="claw_live:claw"
)

for container in "${!DBS[@]}"; do
  IFS=':' read -r db user <<< "${DBS[$container]}"
  echo "Backing up $db..."
  docker exec "$container" \
    pg_dump -U "$user" "$db" > "$BACKUP_DIR/${db}.sql"
done
echo "Backups saved to $BACKUP_DIR"
```

### Restore a PostgreSQL Database

```bash
# Stop the service that uses the database
docker stop claw-chat-service-1

# Drop and recreate the database
docker exec claw-pg-chat \
  psql -U claw -d postgres -c "DROP DATABASE IF EXISTS claw_chat;"
docker exec claw-pg-chat \
  psql -U claw -d postgres -c "CREATE DATABASE claw_chat OWNER claw;"

# Restore from backup
docker exec -i claw-pg-chat \
  psql -U claw claw_chat < backup_chat_20250101_120000.sql

# Restart the service
docker start claw-chat-service-1
```

### Prisma Migration Rollback

Migrations are forward only. To undo a change, plan a new migration that reverses it and release it
([migration guide](../06-data/database-migration-guide.md#rolling-back)). Do not delete rows from `prisma.ledger` and do
not delete an applied migration folder.

The commands below are for the development stack. In a production image, run them from `/app` as
`node tools/prisma/orm-cli.mjs ...`.

```bash
# Check current migration status
docker exec claw-chat-service-1 node ../../tools/prisma/orm-cli.mjs migration status

# List executed migrations
docker exec claw-chat-service-1 node ../../tools/prisma/orm-cli.mjs migration log

# Check the database against the contract
docker exec claw-chat-service-1 node ../../tools/prisma/orm-cli.mjs db verify
```

`scripts/rollback/*.sql` named after Prisma 7 migrations are only for a database that Prisma 8 has not signed
([Prisma 8 runbook](runbook-prisma-8-migration.md#going-back)).

## MongoDB Databases

| Database   | Service     | Contains                 |
| ---------- | ----------- | ------------------------ |
| claw_audit | audit       | Audit logs, usage ledger |
| claw_logs  | client-logs | Frontend logs (TTL 30d)  |
| claw_logs  | server-logs | Backend logs (TTL 30d)   |

### Backup MongoDB

```bash
# Backup all MongoDB databases
docker exec claw-mongodb \
  mongodump --username claw_user --password "$MONGO_PASSWORD" \
  --authenticationDatabase admin --out /tmp/mongodump

# Copy to host
docker cp \
  claw-mongodb:/tmp/mongodump ./backups/mongodump_$(date +%Y%m%d)
```

### Restore MongoDB

```bash
# Copy backup to container
docker cp \
  ./backups/mongodump_20250101 claw-mongodb:/tmp/mongodump

# Restore
docker exec claw-mongodb \
  mongorestore --username claw_user --password "$MONGO_PASSWORD" \
  --authenticationDatabase admin /tmp/mongodump

# Restart affected services
docker restart claw-audit-service claw-client-logs-service claw-server-logs-service
```

## Data Volume Management

### List Volumes

```bash
docker volume ls | grep claw
```

### Volume Backup (Complete)

```bash
# Backup a named volume
docker run --rm -v claw_pg-chat-data:/data -v $(pwd)/backups:/backup \
  alpine tar czf /backup/pg-chat-data.tar.gz -C /data .
```

### Volume Restore

```bash
# Restore a named volume
docker run --rm -v claw_pg-chat-data:/data -v $(pwd)/backups:/backup \
  alpine sh -c "cd /data && tar xzf /backup/pg-chat-data.tar.gz"
```

## Emergency: Complete Data Reset

If you need to start fresh (destroys all data):

```bash
# Stop everything
./scripts/claw.sh down

# Remove all volumes (`claw.sh down -v` does not do this: the script ignores `-v`)
docker volume ls -q --filter name=claw_ | xargs -r docker volume rm

# Start fresh
./scripts/claw.sh up -d

# Re-run seeds
# The Ollama model catalog re-seeds itself at boot (CatalogSeedService):
./scripts/claw.sh service:recreate ollama-service
```

## Image versions and planned updates

Checked 2026-12-24. A deploy never recreates a database, Redis or RabbitMQ container of
`docker/docker-compose.prod.databases.yml` (the file scanner `clamav` in that file is the one exception), so these updates
are done by an operator. A deploy only warns that a service runs an older definition than the file.

### Why PostgreSQL is pinned to `pg16-bookworm`

The `pgvector/pgvector:pg16` tag now points at Debian 13 (trixie). Existing data directories were initialised on Debian 12
(bookworm, glibc 2.36). A new glibc changes collation rules, and text indexes built under the old rules can then return wrong
results or miss duplicates. Every compose file, the restore scripts and the QA stack therefore use `pg16-bookworm`. Moving to
a newer Debian is a separate, planned change: dump and restore, or `REINDEX` every database and then
`ALTER DATABASE <name> REFRESH COLLATION VERSION`.

### Update one store with the script

Before 2026-12-24 this was a manual `pull` and `up -d --no-deps`, with no checks and no way back. That loses the whole
RabbitMQ broker (see below), so use `scripts/ops/update-datastore.sh`. It takes one compose service at a time:
`pg-<name>`, `mongodb`, `mongo-security-watchdog`, `redis` or `rabbitmq`. It is a dry run unless `--apply` is given.

1. Prove the latest backup restores into a throwaway container ([runbook-backups.md](runbook-backups.md)). The script
   cannot do this: the private key is not on the server.
2. Choose a quiet window. On the server, from the repository root:

```bash
sudo bash scripts/ops/update-datastore.sh pg-chat                    # dry run: versions, backup, definition drift
sudo bash scripts/backup/claw-backup.sh --no-prune                   # must end GOOD
sudo bash scripts/ops/update-datastore.sh pg-chat --apply
sudo bash scripts/ops/update-datastore.sh pg-chat --extensions       # PostgreSQL only; lists what would change
sudo bash scripts/ops/update-datastore.sh pg-chat --extensions --apply
```

3. Read the logs of the services that use the store before the next one.

**What `--apply` does.** Checks the backup, pulls, keeps the old image as `claw-previous/<service>`, records what the
store holds, stops the container (120 s allowed), makes the new one, starts it only when it has the same volume, waits for
its health check and compares:

| Store      | Stops with an error when                                                                                        |
| ---------- | --------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | a database, table or sequence is gone or smaller, an index is invalid, or a collation version no longer matches |
| MongoDB    | a collection or index is gone, a collection became empty, or the feature compatibility version changed          |
| Redis      | the database became empty                                                                                       |
| RabbitMQ   | a vhost, durable queue, user or feature flag is gone                                                            |

Every store also has to use the same volume and networks as before. Other differences (a queue that was consumed,
expired keys) are printed as `note`.

**It refuses, and changes nothing (exit 3), when:** there is no good backup of that container younger than 120 minutes
(`--max-backup-age`), its time lies in the future, or a PostgreSQL database was made after it; the new image is another major line (PostgreSQL: major; others: major.minor) or older; a
PostgreSQL image is built for another Debian release; Redis has no persistence; the compose file names another volume than
the container uses; an index is already invalid or a collation already differs; a PostgreSQL database has a name with
characters other than letters, digits, `_` and `-` (it is never skipped: comparing its rows is the proof).

**It never runs beside a deploy or a backup** (exit 75): it holds their locks until it ends, so a deploy that starts meanwhile
waits.

**When it is cut short.** If the new container cannot be made, or the SSH session closes between the stop and the start, the
old container is started again. A run that ended before its checks passed stays recorded as open: the next `--apply` compares
the data again and does not say "nothing to do".

**Recreating also applies the current definition** of the compose file. The dry run prints a `NOTE` when the running
container was made from an older one: read what differs before `--apply`.

### The way back

```bash
sudo bash scripts/ops/update-datastore.sh <service> --rollback            # dry run
sudo bash scripts/ops/update-datastore.sh <service> --rollback --apply
```

It works when the store is down too. The next `--apply` moves forward again. A later `claw.sh db:up` also uses the
compose tag, so it moves a rolled-back container forward.

| Store      | Way back                                                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | old image, same volume. **Closed once `--extensions --apply` ran** and the old image has an older `vector`: then restore from the backup                       |
| MongoDB    | old image, same volume (same feature compatibility version)                                                                                                    |
| Redis      | old image, same volume                                                                                                                                         |
| RabbitMQ   | the older patch **cannot read** what the newer one wrote and crash-loops. The script puts back the data copy it took before the update; anything newer is lost |

After a RabbitMQ `--rollback` the broker is compared with what it held before the update. When the copy is older than
`--max-backup-age` the way back is refused, because everything newer would be lost; the message names the value that accepts
that. The newest data is copied first, under a new name each time, so a second try never replaces it.

The RabbitMQ copy is `/var/lib/claw-datastore-update/rabbitmq.data.tar` (root only, holds password hashes). Delete it
and every `rabbitmq.data.tar.before-rollback.*` once the update is accepted.

**RabbitMQ node name.** A node is named after the container's host name, which the compose file does not set. A plain
recreate gets a new name and starts an **empty broker**; the old data stays on the volume, unused. The script carries
the old host name over. Never recreate `claw-rabbitmq` by hand without it.

### What was rehearsed

2026-12-24, on throwaway containers with made-up data, built from the production compose definitions: an old patch of
each line to the newest one and back, on the same volume.

| Store      | Rehearsed        | Unavailable to a client | Until healthy | Note                                                                      |
| ---------- | ---------------- | ----------------------- | ------------- | ------------------------------------------------------------------------- |
| PostgreSQL | 16.3 to 16.16    | about 2 s               | about 13 s    | same Debian, same collation; index, text and vector results identical     |
| MongoDB    | 7.0.14 to 7.0.50 | 5 to 10 s               | about 14 s    | feature compatibility stays 7.0                                           |
| Redis      | 7.4.0 to 7.4.12  | about 2 s               | about 13 s    | non-persistent messages in flight are lost, as at any restart             |
| RabbitMQ   | 3.13.1 to 3.13.7 | about 45 s              | about 45 s    | persistent messages kept; a non-persistent message is lost at any restart |

2026-12-25, after a second review changed the script: Redis (7.4.0 to 7.4.12) and RabbitMQ (3.13.1 to 3.13.7) went forward and
back again, a compose file with another volume was refused, and a run killed after the stop started the old broker again.
PostgreSQL and MongoDB were not run again with the changed script; its tests cover them with a stand-in for docker.

The sample data was small (under a million rows). Larger stores take longer to stop and start, and services need a few
seconds more to reconnect.

### What each store needs afterwards

- **PostgreSQL.** The image can ship a newer `vector` than the databases use. The old version keeps working with the new
  image until `--extensions --apply` runs. Read the [16.x release notes](https://www.postgresql.org/docs/16/release.html)
  between the two versions for indexes to rebuild: the notes of 16.15 and 16.16 name `pg_trgm` GiST, `btree_gist`,
  `ltree` and unbounded `bpchar` indexes (ClawAI's migrations create none), and GIN indexes if corruption is suspected.
- **MongoDB, Redis.** Nothing.
- **RabbitMQ.** Nothing on 3.x. 3.13.7 is its last patch; the move to 4.x is its own change.

### RabbitMQ 3.13 to 4.x

1. Read the vendor's upgrade page for the hop permitted from 3.13. It was not verified here.
2. `rabbitmqctl enable_feature_flag all` on the running 3.13 and confirm with `rabbitmqctl list_feature_flags`.
3. Restore a copy into a throwaway broker on the target version and run our publishers and consumers against it. 4.x removes
   classic queue mirroring and restricts transient non-exclusive queues.
4. Change the tag in the compose files and recreate the broker under its old host name. The script refuses another line, so
   this hop needs its own plan. Downgrade is not supported: the way back is a copy of the data folder or the backup.

Firecrawl's own Redis, RabbitMQ and PostgreSQL are in the **services** file, so a broad deploy does recreate them
([runbook-node-runtime-floor.md](runbook-node-runtime-floor.md) covers Firecrawl's images).

## Prevention

- Schedule daily backups of all PostgreSQL databases
- MongoDB logs have a 30-day TTL and do not need regular backups
- Test restore procedures quarterly
- Never plan a migration on a production server -- containers apply committed migrations on start
- Keep migration files in version control -- never delete applied migrations
