# Runbook: the Prisma 7 to Prisma 8 migration

The written plan for moving every PostgreSQL service to Prisma 8, and what to do when a database will not
follow. Decision and reasons: [ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md).

Official sources: [upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v8) ·
[error reference](https://www.prisma.io/docs/orm/reference/error-reference).

> **STRICT: `apps/<service>/deprecated-prisma7-migrations/` is reference only.** Never run, edit, add to or copy it,
> and name it in no script or config ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)).

## In one minute

- Prisma 8 is a new product under the old name: a typed SQL client over an emitted **contract**. There is no
  `PrismaClient`, no `prisma generate`, no `prisma migrate deploy`, no `prisma db seed` and no engine binary.
- **No user data moves.** An existing database is _signed_: Prisma compares the real tables with the baseline
  contract and writes its own records. Then one small migration tidies list columns.
- **Nobody runs anything by hand.** Every container runs `tools/prisma/migrate-service.mjs` before it starts.
- **Prerequisite: release `v1.367.4` or a later Prisma 7 release (up to `v1.367.6`) must have started once** on that database.
  An older database is refused (exit 2), not guessed at. Keep those tags and their release images.
  [Rehearsal runbook](runbook-old-prisma-7-database.md).

## What changed, by file

| Prisma 7                                 | Prisma 8                                                                            |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| `prisma/schema.prisma`                   | `prisma/contract.prisma`                                                            |
| `prisma/migrations/<name>/migration.sql` | `prisma/migrations/app/<name>/{migration.ts,migration.json,ops.json}` + `snapshots` |
| the old `migration.sql` files            | `deprecated-prisma7-migrations/` (service root): reference only, in no image        |
| `npx prisma generate`                    | `npm run prisma:generate` (`tools/prisma/emit-client.mjs`)                          |
| `npx prisma migrate dev --name x`        | `npm run migrate:dev -- --name x` (`tools/prisma/plan-migration.mjs`)               |
| `npx prisma migrate deploy`              | `npm run migrate` (`tools/prisma/migrate-service.mjs`)                              |
| `npx prisma db seed`                     | `npm run seed`                                                                      |
| table `_prisma_migrations`               | tables `prisma.signatures` and `prisma.ledger` (the old table stays, unused)        |
| `new PrismaClient({ adapter })`          | `createPrismaDatabase(url)` from `src/generated/prisma/client`                      |
| `P2002`, `P2003`, `P2034`                | SQLSTATE `23505`, `23503`, `40001`/`40P01` through `@claw/shared-utilities`         |
| `cuid()` ids                             | `cuid2` ids for new rows; old ids stay valid                                        |

## The plan

1. **Contract.** Each `schema.prisma` became a `contract.prisma` that states the same tables, columns, enums,
   defaults and indexes.
2. **Baseline.** `*_baseline` creates that exact schema on an empty database, including what a contract cannot
   say: vector and trigram indexes with an operator class, generated search columns, check constraints,
   triggers, functions and the built-in rows the old SQL inserted.
3. **Adoption.** `prisma/adoption.json` lists every Prisma 7 migration. A database that has them all is signed as
   being at the baseline. Signing compares the schema and changes no table.
4. **`*_lists_never_null`.** Prisma 8 lists are never NULL. Where a service has lists, this migration turns a NULL list into an
   empty one, drops NULL elements and adds `NOT NULL` plus a check. It rewrites only rows that hold a NULL.
5. **Code.** Every repository, transaction, seed and test uses the Prisma 8 client. The query mapping is in
   [the persistence rule](../../rules/10-repositories-and-persistence.md).
6. **Images and pipelines.** No engine download and no copied client. The images run the `db` commands from
   `@prisma/orm-toolchain`; the `prisma` package (with its hosting tools) is a devDependency and is not shipped.

## Before the release

1. Every production service runs release `v1.367.4` or later and is healthy.
2. The role in each `<SERVICE>_DATABASE_URL` may create a schema. Check, per database:

   ```sql
   SELECT current_user, has_database_privilege(current_database(), 'CREATE');
   ```

   If it says `f`, run once as the database owner: `GRANT CREATE ON DATABASE "<db>" TO "<role>";`
   A development volume made before this release needs this too: `create-app-role.sh` only runs on a new volume.

3. A fresh backup exists ([runbook-backups.md](runbook-backups.md)).

### Warnings before the merge

- **Merge at a quiet hour.** `*_lists_never_null` checks whole tables while it holds their lock. How long that takes on production tables was not measured, and the advisory lock that makes replicas wait has no time limit.
- **A production table changed by hand stops the release.** Signing fails (`prisma db sign ... exited 2`), the service retries ten times and stops, and the deployment rolls back. Put the difference back. Do not run the `prisma db update` that the error suggests.
- **Seeds run again when auth, routing and live start in production.** Compare plans, prices and credit packs before and after the release.
- **New ids are `cuid2`.** While old and new code run side by side, or after going back, old code that checks an id with `cuid()` may refuse a new one.
- **Never run `scripts/rollback/*.sql` on a signed database.**
- **Keep the tag `v1.367.4` and the last Prisma 7 release (`v1.367.6`), with their images.** The first is the way forward for an older database, the second the way back for production.
- **If `main` gets another database change before the merge,** recheck the lists in `prisma/adoption.json` and the baselines first. Done up to `v1.367.6`: [one migration](#a-migration-written-for-prisma-7-on-another-branch).

## During the release

Nothing to type. Per service, look for:

```text
[migrate] database state: prisma-7
[migrate] applied <timestamp>_lists_never_null
[entrypoint] migrations applied
```

research-service also logs `applied 20261231T2238_deep_job_expiry_notice`. On a database that ran `v1.367.5` or later the column is
already there, so that migration is only recorded.

Replicas that start together wait for each other on an advisory lock; the later ones log `prisma-8`.

## When a service refuses

The container logs `[migrate] FAILED: ...` and changes no table. It stops at once, except after a failed `db sign`: that is
tried ten times first.

| Message                                | Do this                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `may not create one` (schema)          | Run the `GRANT` it prints, then restart the service                                                                                  |
| `older than the last Prisma 7 release` | Start release `v1.367.4` once, let it migrate, then deploy again                                                                     |
| `migration ... never finished`         | Repair it on `v1.367.4`: section 9 of [the old-database runbook](runbook-old-prisma-7-database.md#9-when-a-migration-never-finished) |
| `table(s) but no Prisma ledger`        | The database is not one of ours or was restored by hand: find out before you go on                                                   |
| `prisma db sign ... exited`            | A table was changed by hand. The output names the difference; put it back and retry                                                  |

## Going back

Put the previous images back. Proven for every service with the real Prisma 7
command line on an upgraded database: the old ledger is untouched and complete, so
Prisma 7 finds nothing to do. The Prisma 7 client then reads every table of all 19 databases, and adding copies of
existing rows failed only where a copy has to (a repeated unique value, a missing id, a guard trigger): the only
schema change is lists `NOT NULL`, with their old default. The `v1.367.4` images of auth and connector
were also started on an upgraded database: healthy, and sign-in worked. Three limits:

- **Go back to the release the database came from.** A research database that went from `v1.367.4` straight to Prisma 8 cannot
  start `v1.367.5` or `v1.367.6`: Prisma 7 tries to add `expiryNoticeAt` again and stops with `P3018` (column already exists). Use
  `v1.367.4` there. Production ran `v1.367.5`, so it goes back to its last release before this one.
- Rows created meanwhile have `cuid2` ids. Where the older code validated an id with `cuid()`, it can refuse one
  that does not start with `c`. Prefer fixing forward once users have written data.
- `scripts/rollback/*.sql` belong to Prisma 7 releases. They remove a row from the Prisma 7 ledger so that the next
  release runs that migration again. **Do not run one on a signed database**: Prisma 8 never reads that ledger, so
  the rows it set aside would stay aside. On an unsigned database the runner notices the missing row and refuses.

The first release is deployed by the previous copy of `scripts/deploy-prod.sh`, which reads Prisma 7 log lines. If
that deployment rolls back, its summary may not name the migrations that ran: read the service's own log.

## A migration written for Prisma 7 on another branch

`tools/__tests__/prisma-migrations-present.test.mjs` fails when a `schema.prisma` or a `migration.sql` comes back.
Put the change in `contract.prisma`, run `npm run migrate:dev -- --name <what_changed>`, copy any data statement
into the new `migration.ts` as `rawSql`, and delete the Prisma 7 files. If that migration already ran in
production, it must be part of the baseline instead, unless the exception below fits. Do not add its folder to
`deprecated-prisma7-migrations/`: that folder is frozen ([ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md)). Ask the owner first.

**The exception: a purely additive change, proven on both kinds of database.** Prisma 8 skips an operation whose check
already holds, and signing accepts an extra nullable column. One case so far: `v1.367.5` added
`research_jobs."expiryNoticeAt"` with the Prisma 7 migration `20261231210000_deep_job_expiry_notice`. Here it is the
ordinary migration `20261231T2238_deep_job_expiry_notice`. The baseline, `adoption.json` and the frozen folder did not
change, so a database at `v1.367.4` gets the column and one at `v1.367.5` keeps it with its values. Before using the
exception again, upgrade a database of each kind with rows in it and compare them.

## Behaviour that differs, on purpose

- A query waits at most 20 s for a pool connection (an upload in file-service waited up to 30 s before). There is no separate wait for a
  transaction to start. A transaction may run 5 s unless the caller says otherwise.
- `updatedAt` is not touched by an upsert that changes nothing.
- User, chat, file, memory, connector, marketplace, recipe and highlight-job search treat `%` and `_` as ordinary characters.
  Model and catalog searches still read them as wildcards, as before.
- Pages sorted by time break ties by id, so no row is skipped or shown twice.

## What was proven

On throwaway PostgreSQL databases, for every service: a database made by the Prisma 7 migrations signs and
migrates with every row count unchanged; running it again does nothing; an empty database ends with the
same tables, columns, defaults, indexes, constraints, triggers, functions and storage options as the old migrations give
(`pg_dump` of both, compared after equal spellings such as `now()` and `CURRENT_TIMESTAMP`; the only additions are the
never-NULL lists with an empty default, and `expiryNoticeAt` on a database that came from `v1.367.4`); four parallel starts are safe; a role without `CREATE`, an old database, an unfinished
migration and an unknown database are each refused. Evidence:
[2026-12-31-prisma-8-migration](../qa-evidence/2026-12-31-prisma-8-migration.md).

Repeated on 2027-01-01 after `main` reached `v1.367.5`: every service, from databases made by that release, and
research-service from both releases with 105,000 made-up rows, using the real images. Every row was unchanged except the NULL lists.

The rewritten repositories run their real SQL in CI, on a fresh database per spec file. Writing those specs found
one serious bug, now fixed: file-service passed an option Prisma 8 refuses, so every upload would have failed.

Default data was compared row by row and nothing is missing: see
[ADR-360](../13-adr/adr-360-every-service-runs-on-prisma-8.md#default-data).

## What can no longer be tested

The specs that replayed one-time upgrade steps of old Prisma 7 migrations (45 cases in auth-service, one each in
routing, payment and thread-generation, and the previous-release rehearsal of research-service) were removed,
because nothing runs those migrations any more. Every database that reaches Prisma 8 has already run the steps.
