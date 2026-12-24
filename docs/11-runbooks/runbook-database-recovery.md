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

If a migration caused issues. The commands below are for the development stack. A production image has no `npx`
([ADR-246](../13-adr/adr-246-production-images-install-from-the-lockfile.md)): use `./node_modules/.bin/prisma`
in its place, with `--prod`.

```bash
# Check current migration status
docker exec claw-chat-service-1 \
  npx prisma migrate status

# List applied migrations
docker exec claw-chat-service-1 \
  npx prisma migrate status --schema=prisma/schema.prisma

# Mark a migration as rolled back (manual SQL required)
# 1. Write the reverse SQL
# 2. Execute it against the database
# 3. Delete the migration record from _prisma_migrations table:
docker exec claw-pg-chat \
  psql -U claw claw_chat -c \
  "DELETE FROM _prisma_migrations WHERE migration_name = '20250101120000_problematic_migration';"

# 4. Delete the migration directory from prisma/migrations/
# 5. Restart the service
```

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

### Steps for every update

1. Take a backup and prove it restores into a throwaway container ([runbook-backups.md](runbook-backups.md)).
2. Choose a quiet window and update one service at a time, from the repository root:
   `docker compose --env-file .env -p claw -f docker/docker-compose.prod.databases.yml pull <service>`, then
   `... up -d --no-deps <service>`.
3. Check the version, the health check and the logs of the services that use it before the next one.

| Store      | Newest of the same line | What the update needs                                                                                                                                                         |
| ---------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | 16.16 (`pg16-bookworm`) | Services `pg-*`. Same major, no dump and restore. Then in each database compare `pg_extension.extversion` for `vector` with the image's, and `ALTER EXTENSION vector UPDATE`. |
| MongoDB    | 7.0.50                  | Services `mongodb` and `mongo-security-watchdog`. Pin `mongo:7.0.50` or pull `mongo:7`. Same feature compatibility version. One node each, so a short outage.                 |
| Redis      | 7.4.12                  | Service `redis`. The data volume carries over. Clients reconnect; live streams are interrupted.                                                                               |
| RabbitMQ   | 3.13.7 (last 3.x)       | No patch left on 3.x. The move to 4.x is its own change: see below.                                                                                                           |

### RabbitMQ 3.13 to 4.x

1. Read the vendor's upgrade page for the hop permitted from 3.13. It was not verified here.
2. `rabbitmqctl enable_feature_flag all` on the running 3.13 and confirm with `rabbitmqctl list_feature_flags`.
3. Restore a copy into a throwaway broker on the target version and run our publishers and consumers against it. 4.x removes
   classic queue mirroring and restricts transient non-exclusive queues.
4. Change the tag in the compose files, then follow the steps above. Downgrade is not supported: the way back is the backup.

Firecrawl's own Redis, RabbitMQ and PostgreSQL are in the **services** file, so a broad deploy does recreate them
([runbook-node-runtime-floor.md](runbook-node-runtime-floor.md) covers Firecrawl's images).

## Prevention

- Schedule daily backups of all PostgreSQL databases
- MongoDB logs have a 30-day TTL and do not need regular backups
- Test restore procedures quarterly
- Never run `prisma migrate dev` in production -- use `prisma migrate deploy`
- Keep migration files in version control -- never delete applied migrations
