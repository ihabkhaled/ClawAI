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
   and no Prisma 7 `schema.prisma` or `migration.sql`.
5. **To verify a service in production:** run `\dt public.*` on its database and
   read `prisma.ledger`. No application tables means this failure.

## Enforcement

- Mechanism: `tools/__tests__/prisma-migrations-present.test.mjs` - every schema ships its migrations.
