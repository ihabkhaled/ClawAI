# Database Lessons

Durable lessons about persistence (PostgreSQL + Prisma per service; Mongo for
audit/client-logs/server-logs; pgvector; migrations). See [README](README.md).

---

### Verify persistence with a read, not with a 2xx (2026-07-24)

**What happened.** A write endpoint returned success while the row was wrong or
absent; the response body (built from in-memory state or a cache) lied about what
actually landed in the DB.

**The durable lesson.** An API's success response is not proof of persistence — caches
and transforms can lie. The only truth is a subsequent read of the store itself.

**How to apply.** After any tested CREATE/UPDATE/DELETE, verify with a direct query
(`docker exec … psql -tAc "SELECT …"`) or a follow-up GET: row count changed as
expected, secret columns exist encrypted even when stripped from the API, deleted rows
actually gone, status transitions reflected.

**Related.** [testing/database-testing-standard](../testing/database-testing-standard.md);
`CLAUDE.md` → QE mindset 3.

---

### Migrations are additive and reversible by default (2026-07-24)

**What happened.** Destructive schema changes (drop/rename in place) risk data loss
and make rollback impossible. Field renames also break FE types silently (see
[known-pitfalls](known-pitfalls.md)).

**The durable lesson.** A migration you can't roll back is a one-way door on
production data. Additive changes (add column, backfill, dual-write, then flip reads,
then drop later) keep the door open.

**How to apply.** Prefer additive migrations. For a field move, use a dual-write
window (write both old and new, read old until drift is zero, then flip reads, drop
old in a follow-up) — exactly the `file_delivery_records` pattern (ADR-054). Never
drop a column in the same release that stops writing it.

**Related.** ADR-054 file-delivery-records; `../docs/features/_template/11-data-and-migration-plan.md`.

---

### Each service owns its schema — no foreign reads, no shared tables (2026-07-24)

**What happened.** The temptation to read another service's table directly recurs
whenever a feature needs cross-context data.

**The durable lesson.** Shared tables reintroduce exactly the coupling database-per-
service was chosen to prevent. One service's migration would then break another's
reads — the failure isolation is gone.

**How to apply.** Cross-context data is HTTP or events only (see
[rabbitmq-lessons](rabbitmq-lessons.md)). Prisma/Mongoose calls live only in
repositories; no raw SQL.

**Related.** ADR-002 database-per-service; [backend-patterns](backend-patterns.md).

---

### Guard unbounded reads and writes (2026-07-24)

**What happened.** Missing pagination limits and unbounded array inputs allowed large
result sets and payloads that pressure memory.

**The durable lesson.** An unbounded query or input is a resource-exhaustion vector
that the happy path never reveals.

**How to apply.** Repositories return bounded pages (default pagination from
`shared-constants`); DTO arrays/strings carry `.max()`. Sweeps and retention jobs
batch (e.g. file retention deletes in batches of 100). Test with over-limit inputs.

**Related.** [backend-patterns](backend-patterns.md);
[testing/database-testing-standard](../testing/database-testing-standard.md).

---

### Traps of Prisma 8 (2026-12-31)

**What happened.** Moving every service from Prisma 7 to 8 surfaced failures that no type check shows.

**The durable lesson.** The migration history and the image are now part of what must be right.

**How to apply.**

- `prisma/migrations/app/refs/db.json` stays at the last migration, or the next plan starts from an old schema and forks the history.
- `apps/<service>/deprecated-prisma7-migrations/` is reference only, VERY STRICT: never run, edit, add to, copy or name it
  ([rules/52](../rules/52-every-schema-ships-a-migration.md), [ADR-360](../docs/13-adr/adr-360-every-service-runs-on-prisma-8.md)).
- `db migrate` needs the emitted `src/generated/prisma/contract.json` in the image.
- The database role needs `CREATE` on the database: Prisma keeps its records in a `prisma` schema.
- A nested create of zero rows throws: skip the relation when the list is empty.
- Prettier ignores `apps/*/prisma/migrations/` on purpose: each package is hashed and reformatting breaks the check.

**Related.** [runbook](../docs/11-runbooks/runbook-prisma-8-migration.md);
[rules/10](../rules/10-repositories-and-persistence.md).

---

### An additive enum value still blocks a rollback (2026-12-22)

**What happened.** New values were added to database enums for daily file counts and new file formats. The migration only adds, so it
looked safe both ways. An older image cannot read a row that holds a value its Prisma client does not know: the query fails for the
whole page of rows, not only for that one.

**The durable lesson.** "Additive" describes the schema, not the data. After the first row with the new value, the old code is no
longer compatible.

**How to apply.** Release the enum value alone first, and the rows and the code that writes them one release later: a rollback, which the
deployer does by itself and maybe at night, then lands on code that reads every row. In that first release, look for code that lists or
accepts the whole enum (`Object.values`, `z.nativeEnum`): it must not offer the value yet. For going back further, write
`scripts/rollback/<migration>.sql`; the deployer only names it, a person runs it, and `tools/__tests__/rollback-sql.test.mjs` asks for it
for every new value. The files that exist today are only for a database still on Prisma 7
([runbook](../docs/11-runbooks/runbook-prisma-8-migration.md)). The auth one is explained in [auth-database-schema](../docs/06-data/auth-database-schema.md).

**Related.** [ADR-319](../docs/13-adr/adr-319-files-made-without-ai-cost-no-tokens-and-have-a-daily-count.md);
[deployment-lessons](deployment-lessons.md).
