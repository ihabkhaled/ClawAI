# Rule 52 — Every Prisma schema ships its migrations

**Why**: file-generation-service ran on `prisma db push` in dev and never
shipped a migration. Production's database held only `_prisma_migrations`,
so the `file_generations` table never existed and every AI file request failed
at its first insert. See
[ADR-104](../docs/13-adr/adr-104-expiring-owner-only-file-downloads.md).

1. **A contract change needs a migration**, created in the same commit:
   edit `prisma/contract.prisma`, then `npm run migrate:dev -- --name <what_changed>`.
   Never `db update` a database other people will deploy.
2. **A service's first migration is a full baseline** (`--name baseline`).
   It is not an `ALTER` on tables that production does not have.
3. **`prisma/migrations/app/refs/db.json` stays at the last migration.** The next
   plan starts from it; behind, the history forks.
4. **Enforced by** `tools/__tests__/prisma-migrations-present.test.mjs`: one
   baseline, complete folders, one unbroken chain with its ref and snapshots,
   and no Prisma 7 `schema.prisma` or `migration.sql` under `prisma/`. It also holds the old folder below to
   its rules.
5. **To verify a service in production:** run `\dt public.*` on its database and
   read `prisma.ledger`. No application tables means this failure.

## The old Prisma 7 migrations are REFERENCE ONLY (VERY STRICT)

`apps/<service>/deprecated-prisma7-migrations/` holds the old Prisma 7 history, at the service root, outside
`prisma/`. Its files are byte-identical to release `v1.367.4`, which had the old layout
(`prisma/migrations/<name>/migration.sql`). A later Prisma 7 migration does not go in either. Why: [ADR-360](../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md).

- **NEVER** use, run, edit or add to it.
- **NEVER** copy it into an image, or into a new service.
- **NEVER** name it in a script or a config, to read, run or generate anything from it.
- **Use instead:** the schema is `prisma/contract.prisma`, the migrations are `prisma/migrations/app`, and the
  first of them, `*_baseline`, is the whole schema. A change is `npm run migrate:dev -- --name <what_changed>`.
- Prisma 8 cannot run the old files. A database that did not finish every old migration is refused (exit 2):
  start release `v1.367.4` once on it, then upgrade
  ([runbook](../docs/11-runbooks/runbook-old-prisma-7-database.md)).
- CI fails on any added, edited or removed file in it: `prisma/adoption.json` holds the checksums.

## Enforcement

- Mechanism: `tools/__tests__/prisma-migrations-present.test.mjs` - every schema ships its migrations.
