# ADR-360: Every service runs on Prisma 8

- Status: Accepted
- Date: 2026-12-31
- Asked by: the owner, who refused running Prisma 7 under new names

## Context

Prisma 8 keeps the name and replaces the product. `PrismaClient`, `prisma generate`, `prisma migrate deploy`,
`prisma db seed` and the engine binaries are gone. In their place: a contract file, an emitted typed client, a query
builder over `pg`, and migrations that are hashed packages. The upgrade guide offers a first step that keeps running
Prisma 7 as `@prisma/prisma7`. That step was built first and rejected: it changes names and postpones the work.

19 services, about 385 repositories and 457 SQL migrations depended on the old one.

## Decision

1. **All 19 services move in one change.** No alias, no second client, no pin.
2. **The old SQL migrations are squashed into one baseline per service**, checked against a database the Prisma 7
   migrations made. An existing database is signed at that baseline and not altered by it.
3. **One runner decides.** `tools/prisma/migrate-service.mjs` recognises an empty, a Prisma 7 and a Prisma 8 database
   and refuses every other one with the action to take. It holds one advisory lock, so replicas cannot race.
4. **Adoption needs the whole Prisma 7 history.** `prisma/adoption.json` lists it. A database that lacks one migration
   is refused, because Prisma 8 would never run it.
5. **Production images do not carry the `prisma` package.** It brings Prisma's hosting tools (chat-service modules:
   1,048 MB with it, 170 MB without, 394 MB on Prisma 7). `@prisma/orm-toolchain` exports the same commands, and
   the images run those with usage reporting off.
6. **What a contract cannot say is written as raw SQL in the baseline**, each with a check before and after: operator
   class indexes (pgvector, trigram), generated search columns, some constraints, triggers and functions.
7. **Lists are never NULL.** A second migration in 15 services cleans the few possible NULLs and adds the constraint
   Prisma 8 expects.
8. **Services do not see database error codes.** `@claw/shared-utilities` answers `isUniqueViolation`,
   `isForeignKeyViolation` and `isTransactionConflict` from SQLSTATE.
9. **Tests use one double** (`@claw/shared-utilities/prisma-testing`) that records what a query says. The
   PostgreSQL specs run the same repositories on a real server.

## Consequences

- A self-hosted installation must start the last Prisma 7 release once before this one.
- The database role needs `CREATE` on its own database, because Prisma keeps its records in a schema named `prisma`.
- New ids are `cuid2`: not ordered by time and not always starting with `c`.
- Going back to the previous images works, with the limits in the runbook.
- Specs that replayed old one-time upgrade steps are gone with those steps.

The plan, the messages and the way back:
[runbook-prisma-8-migration.md](../11-runbooks/runbook-prisma-8-migration.md).
