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

## Prevention

- Schedule daily backups of all PostgreSQL databases
- MongoDB logs have a 30-day TTL and do not need regular backups
- Test restore procedures quarterly
- Never run `prisma migrate dev` in production -- use `prisma migrate deploy`
- Keep migration files in version control -- never delete applied migrations
