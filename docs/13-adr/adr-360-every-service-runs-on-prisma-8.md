# ADR-360: Every service runs on Prisma 8

- Status: Accepted
- Date: 2026-12-31
- Asked by: the owner, who refused running Prisma 7 under new names

> **STRICT: `apps/<service>/deprecated-prisma7-migrations/` is REFERENCE ONLY.** It is never used, run, edited,
> added to, copied into an image or named by a script or config. Prisma 8 cannot run it. The current schema is
> `prisma/contract.prisma`; the migrations are in `prisma/migrations/app`, and the first one, `*_baseline`, is the
> whole schema.

## Context

Prisma 8 keeps the name and replaces the product. `PrismaClient`, `prisma generate`, `prisma migrate deploy`,
`prisma db seed` and the engine binaries are gone. In their place: a contract file, an emitted typed client, a query
builder over `pg`, and migrations that are hashed packages. The upgrade guide offers a first step that keeps running
Prisma 7 as `@prisma/prisma7`. That step was built first and rejected: it changes names and postpones the work.

19 services, about 385 repositories and 458 SQL migrations depended on the old one.

## Decision

1. **All 19 services move in one change.** No alias, no second client, no pin.
2. **One baseline per service replaces the old SQL migrations**, checked against a database the Prisma 7
   migrations made. An existing database is signed at that baseline and not altered by it. The old files are kept as
   history (see "Where the old migrations went").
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
   `*.postgres.spec.ts` files run the repositories on a real server. Most run in CI; 45 older ones that need a store of their own are opt-in and skip there.

## Where the old migrations went

Nothing was thrown away. Each of the 19 services has `apps/<service>/deprecated-prisma7-migrations/` at the service root:
458 `<name>/migration.sql`, 19 `migration_lock.toml` and 19 old `schema.prisma` files in all, each byte-identical to
release `v1.367.4`, plus a `README.md`. It is a pure rename: no file content changed.

- **Why out of `prisma/migrations`:** Prisma 8 cannot run a `migration.sql`. Left there they would look like work that
  still runs.
- **Why at the service root:** the Dockerfiles copy `prisma/` into the images. A folder beside it is not copied, and
  `.dockerignore` leaves it out as well.
- **Why they stay:** they explain how each table came to be, and they are the names a database must have finished.
- **Checksums:** `prisma/adoption.json` lists the migration names (`prisma7Migrations`) and a sha256 of every history
  file except the README (`prisma7Files`).
- **What CI checks, on names:** every push and pull request runs `tools/__tests__/prisma-migrations-present.test.mjs`.
  It fails when a history file is added, edited or removed, when the folder names differ from `adoption.json`, or when a
  script or config starts to name the folder.
- **What CI checks, on images:** `tools/docker/check-image-has-no-old-migrations.sh` refuses a built image that holds the
  history. It runs in `image-scan`, so only for images whose production Dockerfile changed.

**The tag.** `v1.367.4` is the release the history was taken from (`prisma/migrations/<name>/migration.sql`); the release
that carries this change is the first with the folder. Keep the tag **and its release images**: they are how an older
database is brought up to date. Nobody changed any tag setting, so nothing but this note protects them.

**What came after it.** `v1.367.5` and `v1.367.6` were still on Prisma 7. The first added one migration,
`20261231210000_deep_job_expiry_notice` in research-service (one nullable column). The history stays frozen at `v1.367.4`,
so that file is not in the folder nor in `adoption.json`. Its column is the ordinary Prisma 8 migration
`20261231T2238_deep_job_expiry_notice`, which adds it where it is missing and skips it where production already has it.
Both were proven with rows; when this is allowed is in
[the runbook](../11-runbooks/runbook-prisma-8-migration.md#a-migration-written-for-prisma-7-on-another-branch).

**The refusal.** A database that did not finish every old migration is refused (exit 2). The error names the tag
`v1.367.4` and the runbook: start that release once on the database, then upgrade. A migration that failed halfway must first be marked rolled back.
Both ways were rehearsed on 2026-12-31 with the real `v1.367.4` images of auth and connector; steps and results are in
[runbook-old-prisma-7-database.md](../11-runbooks/runbook-old-prisma-7-database.md).

## What a database gets

- **A new installation** runs one to three migrations per service: `*_baseline` makes every table, index, function and
  built-in row in one step, then `*_lists_never_null` where the service has lists. research-service has a third,
  `*_deep_job_expiry_notice`. After that the seeds run as before.
- **An existing production database** does not run the baseline. The runner checks that all old migrations finished,
  compares the real tables with the baseline and writes its own record in the schema `prisma`. Then it runs
  `*_lists_never_null` and any later migration. No default row is added, changed or removed, so an administrator's values stay.

## Default data

The old migrations hold 171 statements that write rows. Checked on 2026-12-31 on empty databases: every table built the
old way was compared with the same table built the new way, row by row and value by value, with ids matched by name.
**No row and no value is missing, so nothing had to be fixed.**

| Service           | Rows a new installation starts with                                                           | Came from (old)                                         | Comes from (now) |
| ----------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------- |
| connector         | 23 provider definitions                                                                       | `20261003150000_seed_builtin_provider_definitions`      | baseline         |
| routing           | 5 model registry rows                                                                         | `20261031120000_media_output_modalities`                | baseline         |
| thread-generation | 12 worker slots                                                                               | `20261005120000`, `20261014120000` and `20261014180000` | baseline         |
| workspace         | 12 sync cadences                                                                              | `20260424100000_add_sync_cadence_and_cursors`           | baseline         |
| auth              | 319: plans, prices, features, credit packs, roles, permissions, settings, first administrator | `npm run seed`                                          | the same seed    |
| routing           | 714 model prices, 1 seed record                                                               | `npm run seed`                                          | the same seed    |
| live              | 2 policies (live, highlights)                                                                 | `npm run seed`                                          | the same seed    |
| ollama            | 623 model catalog rows                                                                        | the service at start, or `npm run seed:catalog`         | the same         |
| llamacpp          | 12 model catalog rows                                                                         | the service at start, or `npm run seed:catalog`         | the same         |
| the other 11      | none                                                                                          | none                                                    | none             |

Every other data statement changes rows that only a used database has, so a new installation does not need it. They are
grouped by table here; the files are in the history folder.

| Service         | Rows they changed in a used database                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| auth (65)       | plans, plan features and price shares, trials, users, sessions, roles, usage, wallets, deep research admissions |
| connector (35)  | `connector_models` kinds, modalities and exposure, `connectors`, model events                                   |
| live (16)       | new policy versions made from the active one, provider costs, uploads, retry style                              |
| research (13)   | plan limits, paused jobs, runs of removed jobs                                                                  |
| chat (9)        | thread models and context switch, share language, unfinished shared answers, daily usage                        |
| routing (8)     | registry modalities, assistant models, router chain                                                             |
| memory (6)      | context packs and their items                                                                                   |
| threads (4)     | search texts and untitled threads                                                                               |
| file (3)        | speech model settings, picture purpose                                                                          |
| payment (2)     | refunds, checkout sessions                                                                                      |
| plugin (2)      | duplicate consent requests                                                                                      |
| file-generation | 1 statement: kind of older files                                                                                |

Replaying all of them over a freshly seeded installation showed where an old value differs from the one it starts with:
only auth plans, plan features and role lists, and one highlight setting. Each time the new installation has the current
value: the plan limits match [plan-allowances.md](../business/plan-allowances.md), both roles offer exactly what they
grant, and highlight results stay 4 hours because the code falls back to 4.

## Not proven

- The upgrade was never run on the real production databases or on a copy of them. It was run on databases built by all
  the old migrations, with made-up rows. A table changed by hand in production would be refused, not repaired.
- The timing on large tables was not measured. `*_lists_never_null` checks every row of a table that has lists.
- Release `v1.367.5` was not started as a service on an upgraded database. Its Prisma 7 command finds nothing to do there.
- Release `v1.367.4` was started on an upgraded database for auth and connector only (healthy, sign-in worked). For the
  other 17 services the Prisma 7 command and client were run on it, not the image.
- In CI, 45 opt-in database specs (auth, live, payment, research; money rules among them) are skipped, as before this
  change. They passed by hand on 2026-12-31, run with related specs: 840 tests, 23 skipped.
- Image checks in CI cover the images whose Dockerfile changed. All 25 production images were checked by hand once.
- No installer was run on a clean machine, and the full compose stack was not started on this branch.
- The backup restore proof, the Docker rollback rehearsal and the load tests were not run on Prisma 8.
- No browser test was run.

## Consequences

- A self-hosted installation must start release `v1.367.4` once before this one.
- The database role needs `CREATE` on its own database, because Prisma keeps its records in a schema named `prisma`.
- New ids are `cuid2`: not ordered by time and not always starting with `c`.
- Going back to the previous images works, with the limits in the runbook.
- Specs that replayed old one-time upgrade steps are gone, because nothing runs those steps any more.

The plan, the messages and the way back:
[runbook-prisma-8-migration.md](../11-runbooks/runbook-prisma-8-migration.md).
