# Research schema matches its migrations again

Date: 2026-12-30. Service: research-service.

## Before

`schema.prisma` disagreed with the database its own migrations build. `prisma migrate diff` from a freshly migrated
database to the schema printed statements nobody asked for:

1. `DROP INDEX` for the three Deep research search indexes (full-text and trigram), made by hand-written SQL.
2. `maxConcurrentJobs SET DEFAULT 1` and `platformMonthlyBudgetMicroUsd DROP DEFAULT`, undoing the launch defaults.
3. `searchDocument DROP DEFAULT`. The column is generated, so PostgreSQL refuses the statement and the deployment of
   that migration would fail.

The first was waiting for the next research migration. The second also had an effect today: the Prisma client writes
its own schema default on a create, so an administrator's first save on a database without a config row stored 1 job at
once instead of 3. A running worker normally creates the row first (raw insert, database default), which hides it.

## After

The schema declares the two column defaults, the three indexes and the generated expression. The diff is empty.
No migration ships, no stored row changes and no setting changes.

## Guard

`apps/claw-research-service/src/modules/deep-research/__tests__/deep-job-schema-parity.spec.ts` replays the migration
SQL and fails when a config default, a hand-written GIN index or a generated column is missing from the schema.
The general habit is in [add-migration](../../skills/add-migration.md).
