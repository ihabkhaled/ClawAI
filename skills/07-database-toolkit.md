# Skill: Database Toolkit

> Use this skill for Prisma migrations, DB inspection, seed data, and pgvector operations.

---

## Prisma Workflow

**VERY STRICT:** `apps/<service>/deprecated-prisma7-migrations/` is reference only: never run, edit, add to, copy or
name it ([rule 52](../rules/52-every-schema-ships-a-migration.md), [ADR-360](../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md)).

### Create Migration (Dev)

```bash
cd apps/claw-<service>-service

# Plan the next migration from prisma/contract.prisma (no database needed), then apply it
npm run migrate:dev -- --name <descriptive_name>
npm run migrate

# Examples:
npm run migrate:dev -- --name add_model_lifecycle_field
npm run migrate:dev -- --name add_connector_base_url
```

### Apply Existing Migrations (Production/Docker)

```bash
# This runs automatically in the service entrypoint (tools/prisma/migrate-service.mjs)
# Manual run inside container
docker restart claw-chat-service
```

What was applied is in `prisma.ledger`. A refusal is explained in the
[Prisma 8 runbook](../docs/11-runbooks/runbook-prisma-8-migration.md).

### Reset DB (Dev only — destroys all data)

Remove the service's dev database volume (or drop and recreate the database), then start the service:
an empty database gets every migration.

### Generate Prisma Client (after contract changes)

```bash
cd apps/claw-<service>-service
npm run prisma:generate
```

---

## PostgreSQL Quick Queries

```bash
# List all tables in a service DB
docker exec claw-db-chat psql -U claw_user -d claw_chat \
  -tAc "SELECT table_name FROM information_schema.tables WHERE table_schema='public';"

# Count records in any table
docker exec claw-db-connectors psql -U claw_user -d claw_connectors \
  -tAc 'SELECT COUNT(*) FROM "Connector";'

# Check table structure
docker exec claw-db-chat psql -U claw_user -d claw_chat \
  -c '\d "ChatMessage"'

# Get recent records
docker exec claw-db-chat psql -U claw_user -d claw_chat \
  -tAc 'SELECT id, role, provider, model, createdAt FROM "ChatMessage" ORDER BY "createdAt" DESC LIMIT 5;'

# Check if a value exists
docker exec claw-db-connectors psql -U claw_user -d claw_connectors \
  -tAc "SELECT COUNT(*) FROM \"ConnectorModel\" WHERE provider = 'OLLAMA';"

# Verify sensitive field is stored but NOT leaked
docker exec claw-db-connectors psql -U claw_user -d claw_connectors \
  -tAc "SELECT id, name, provider, \"encryptedConfig\" IS NOT NULL AS has_encrypted_config FROM \"Connector\";"
```

---

## Database Port Map

| Service   | Container          | DB Name               | Host Port |
| --------- | ------------------ | --------------------- | --------- |
| auth      | claw-db-auth       | claw_auth             | 5441      |
| chat      | claw-db-chat       | claw_chat             | 5442      |
| connector | claw-db-connectors | claw_connectors       | 5443      |
| routing   | claw-db-routing    | claw_routing          | 5444      |
| memory    | claw-db-memory     | claw_memory           | 5445      |
| file      | claw-db-file       | claw_files            | 5446      |
| ollama    | claw-db-ollama     | claw_ollama           | 5447      |
| image     | claw-db-image      | claw_images           | 5448      |
| file-gen  | claw-db-file-gen   | claw_file_generations | 5449      |
| agent     | claw-db-agent      | claw_agent            | 5450      |
| research  | claw-db-research   | claw_research         | 5451      |

```bash
# Direct host connection (useful for GUI tools like TablePlus)
psql postgresql://claw_user:claw_password@localhost:5442/claw_chat
```

---

## MongoDB Quick Queries

```bash
# Connect to MongoDB shell
docker exec -it claw-mongo mongosh

# Connect to specific DB
docker exec -it claw-mongo mongosh claw_audit
docker exec -it claw-mongo mongosh claw_logs_client
docker exec -it claw-mongo mongosh claw_logs_server

# Count documents
docker exec claw-mongo mongosh --quiet --eval \
  'db.getSiblingDB("claw_audit").auditLogs.countDocuments()'

# Get recent documents
docker exec claw-mongo mongosh claw_audit --eval \
  'db.auditLogs.find().sort({createdAt:-1}).limit(5).pretty()'

# Query by field
docker exec claw-mongo mongosh claw_audit --eval \
  'db.auditLogs.find({action: "CONNECTOR_CREATED"}).limit(3).pretty()'
```

---

## Seed Scripts

```bash
# Every shipped seeder, once each, versioned (what a release runs)
npm run seed:versioned

# Ollama model catalog — seeded at boot by CatalogSeedService; a manual run
# (seed:catalog uses tsx through npx; tsx is not a declared dependency):
npm run seed:catalog --workspace=claw-ollama-service

# Auth admin user + plans (runs automatically on dev startup; prisma/seed.cjs)
npm run seed --workspace=claw-auth-service

# Routing policies (prisma/seed.cjs)
npm run seed --workspace=claw-routing-service
```

---

## pgvector Operations

The memory service uses pgvector for semantic search:

```bash
# Check pgvector extension is installed
docker exec claw-db-memory psql -U claw_user -d claw_memory \
  -tAc "SELECT extname FROM pg_extension WHERE extname = 'vector';"

# Check vector column exists
docker exec claw-db-memory psql -U claw_user -d claw_memory \
  -c '\d "MemoryRecord"' | grep embedding

# Count memories with embeddings
docker exec claw-db-memory psql -U claw_user -d claw_memory \
  -tAc 'SELECT COUNT(*) FROM "MemoryRecord" WHERE embedding IS NOT NULL;'
```

---

## Migration Naming Conventions

Good migration names:

```
add_<field>_to_<table>           → add_base_url_to_connector
create_<table>_table             → create_routing_policy_table
add_<index>_index_on_<table>     → add_user_id_index_on_chat_thread
rename_<old>_to_<new>_in_<table> → rename_config_to_encrypted_config
drop_<table>_table               → drop_legacy_sessions_table
```

---

## Common Prisma Contract Patterns

### Cuid IDs (standard)

```prisma
id String @id @onCreate(cuid(2))
```

### Timestamps (always include)

```prisma
createdAt DateTime(storage: timestamp) @default(now()) @onCreate(now())
updatedAt DateTime(storage: timestamp) @onCreate(now()) @onUpdate(now())
```

### Soft delete (if needed)

```prisma
deletedAt DateTime?

@@index([deletedAt])
```

### pgvector embedding

```prisma
embedding Unsupported("vector(1536)")?

@@index([userId])
```

### Encrypted field pattern

```prisma
encryptedConfig String  // AES-256-GCM encrypted JSON blob
// NEVER return this field in API responses
```

### Enum with Prisma

```prisma
enum ConnectorStatus {
  PENDING
  HEALTHY
  DOWN
  DEGRADED
}
```
