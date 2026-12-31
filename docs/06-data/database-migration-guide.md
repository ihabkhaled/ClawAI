# Database Migration Guide

How to create, apply, and manage database migrations across ClawAI's 19 PostgreSQL databases.

The move from Prisma 7 to Prisma 8, and what to do when a database is refused, is in the
[Prisma 8 runbook](../11-runbooks/runbook-prisma-8-migration.md).

---

## Overview

- **ORM**: Prisma 8 (`@prisma/orm-postgres`): a typed SQL client over an emitted contract. There is no `PrismaClient`
  and no engine binary.
- **19 PostgreSQL databases**, one per service: agent, auth, chat, connector, file, file-generation, image, incident,
  live, llamacpp, memory, ollama, payment, plugin, research, routing, thread-generation, threads and workspace.
- **3 MongoDB databases**: claw_audit, claw_client_logs, claw_server_logs (no migrations — schema-on-write)
- Each service has its own contract at `apps/claw-<service>/prisma/contract.prisma`

---

## Creating a Migration

### 1. Modify the Contract

Edit the contract file for the target service:

```
apps/claw-<service>/prisma/contract.prisma
```

### 2. Plan the Migration

```bash
cd apps/claw-<service>
npm run migrate:dev -- --name <descriptive_name>
```

This emits the contract, writes the next migration and moves the `db` ref to it. It needs no database. Read the written
`migration.ts` before you commit it. A data change goes into the same file as `rawSql`.

Naming conventions:

- `add_<table>` — new table
- `add_<column>_to_<table>` — new column
- `remove_<column>_from_<table>` — column removal
- `alter_<column>_in_<table>` — column modification
- `add_index_on_<table>_<columns>` — new index

Example:

```bash
cd apps/claw-chat-service
npm run migrate:dev -- --name add_feedback_to_messages
```

### 3. Generate the Client

`migrate:dev` already does it. On its own:

```bash
npm run prisma:generate
```

This emits the contract and writes `contract.json`, `contract.d.ts`, `index.ts` (enums and row types) and `client.ts`
(`createPrismaDatabase`) into `src/generated/prisma/`. The folder is git-ignored. It needs no database.

---

## Applying Migrations

Every container runs `tools/prisma/migrate-service.mjs` before it starts. Nobody runs anything by hand.

- An empty or Prisma 8 database is migrated (`prisma db migrate`).
- A database made by Prisma 7, at release `v1.367.4` or later, is signed once at the baseline, then migrated.
- Any other database is refused with exit code 2, and nothing is changed.

One advisory lock covers the run, so replicas that start together wait for each other.

### Docker (Dev and Prod)

The dev entrypoint runs `npm run prisma:generate`, then `npm run migrate`. The production entrypoint
(`scripts/docker-entrypoint.prod.sh`) runs `node tools/prisma/migrate-service.mjs`. Both retry while Postgres boots.

### Manual Application

```bash
cd apps/claw-<service>
npm run migrate            # needs <SERVICE>_DATABASE_URL
```

All services at once: `npm run migrate:all`.

The role in `<SERVICE>_DATABASE_URL` needs `CREATE` on the database, because Prisma 8 keeps its records
(`prisma.signatures`, `prisma.ledger`) in its own schema.

---

## Rolling Back

Migrations are forward only. To undo one, change the contract back and plan a new migration.

```bash
# If you added a column and need to remove it
cd apps/claw-chat-service
# Edit contract.prisma to remove the column
npm run migrate:dev -- --name remove_bad_column
```

A deployment never reverses a migration. A migration that adds an enum value also needs
`scripts/rollback/<migration>.sql` (`tools/__tests__/rollback-sql.test.mjs`). The files named after Prisma 7
migrations are only for a database that Prisma 8 has not signed.

---

## Seed Data

### Running Seeds

```bash
cd apps/claw-<service>
npm run seed            # where the service has one
```

Release lane: `npm run seed:versioned` (part of `npm run release:prepare`) runs `npm run seed` in every workspace that
ships `prisma/seed.cjs`, `seed.js` or `seed.ts`. A production container seeds on start when `SEED_ON_START=true`.

### Existing Seeds

| Service | Seed File                               | What It Seeds                                                                                          |
| ------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| auth    | `prisma/seed.cjs`                       | Admin user, plan catalog, credit packages (`prisma/seeders/`); permissions: `npm run seed:permissions` |
| live    | `prisma/seeders/live-policy.seeder.cjs` | Live Intelligence policy version 1                                                                     |
| ollama  | `prisma/seed-catalog.ts`                | Model catalog (`npm run seed:catalog`; also seeded at boot)                                            |
| routing | `prisma/seed.cjs`                       | Model cost versions (also seeded at boot by `ModelCostSeedService`)                                    |

### Creating a New Seed

1. Write `prisma/seed.cjs` as plain JavaScript: the production image ships no TypeScript tree and no TypeScript runner
   (`apps/claw-routing-service/prisma/seed.cjs` is the template).
2. Get the client from `prisma/seed-client.cjs` (`createSeedClient(url)`). It reads the emitted `contract.json`.
3. Use `db.transaction` for atomic operations; make every write idempotent (upsert or `onConflict: 'skip'`).
4. Add `"seed": "node prisma/seed.cjs"` to the service's `package.json` scripts. That is the one place that names the
   seed file.

---

## Migration Files

```
apps/claw-<service>/prisma/
  contract.prisma
  adoption.json                      # the Prisma 7 migrations a database must have before it is signed
  migrations/
    app/
      <timestamp>_baseline/          # migration.ts, migration.json, ops.json
      <timestamp>_<name>/
      refs/db.json                   # where the next plan starts from
    snapshots/<hash>/                # contract.json and contract.d.ts
```

All of it is committed to git. A migration is never edited after it has run anywhere. The baseline also holds what a
contract cannot say: operator-class indexes, generated search columns, check constraints, triggers, functions and
built-in rows. `tools/__tests__/prisma-migrations-present.test.mjs` fails when a `schema.prisma` or a `migration.sql`
comes back into use.

> **STRICT: `apps/claw-<service>/deprecated-prisma7-migrations/` is reference only.** It holds the Prisma 7 history.
> Never run, edit, add to or copy it, and name it in no script or config. Plan migrations only as above
> ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

---

## Database Reset

For development only. There is no reset command: drop the database (or remove its volume), create it again and start the
service. The entrypoint applies all migrations and, for auth, seeds.

```bash
docker rm -f claw-pg-<service> && docker volume rm <volume>   # DESTROYS ALL DATA
./scripts/claw.sh up -d
```

---

## Docker Database Management

### Creating a New PostgreSQL Instance

When adding a new service with its own database:

1. Add database container to all Docker compose files:

```yaml
pg-<service>:
  image: postgres:16
  environment:
    POSTGRES_USER: ${PG_<SERVICE>_USER}
    POSTGRES_PASSWORD: ${PG_<SERVICE>_PASSWORD}
    POSTGRES_DB: ${PG_<SERVICE>_DB}
  ports:
    - '${PG_<SERVICE>_PORT}:5432'
  volumes:
    - pg-<service>-data:/var/lib/postgresql/data
```

2. Add env vars to `.env`, `.env.example`, install scripts

3. Add volume to compose volumes section

4. Add DATABASE_URL to `.env`:

```
<SERVICE>_DATABASE_URL=postgresql://claw:claw_secret@pg-<service>:5432/claw_<service>?schema=public
```

---

## Best Practices

1. **Always plan with `npm run migrate:dev`** — add by hand only what a contract cannot say, as `rawSql`
2. **Test migrations** on a fresh database and on a copy made by the previous release
3. **Make seeds idempotent**
4. **Never edit** an applied migration — plan a new one
5. **Commit** the whole migration folder, the ref and the snapshot
6. **Use descriptive names** for migrations
7. **One schema change per migration** when possible
8. **Add indexes** for any column used in WHERE, ORDER BY, or JOIN
9. **Use cascade deletes** in the contract for parent-child relationships
10. **Run `npm run prisma:generate`** after contract changes to update the typed client

---

## Troubleshooting

### A service refuses to migrate

The log says `[migrate] FAILED: ...`. The table of messages and fixes is in the
[Prisma 8 runbook](../11-runbooks/runbook-prisma-8-migration.md#when-a-service-refuses).

### Migration conflicts

If two developers plan migrations from the same base, delete your unapplied folder, restore `refs/db.json`, merge, and
plan again.

### Drift detection

Check the live database against the contract (needs `<SERVICE>_DATABASE_URL`):

```bash
cd apps/claw-<service>
node ../../tools/prisma/orm-cli.mjs db verify
```
