# Storage for paused and policy-priced Deep research

Date: 2026-12-30. Services: auth-service, research-service.

## Before

A Deep research job could only run, write and end. Its money lived in one price per admission and one spent total per
job. Four of the sweeps read the whole job table.

## After

- auth-service can store the terms an admission freezes, its price lines, its top-ups and a `WALLET` billing value, and
  two plan columns: may start (filled where empty by a new seeder) and days a report is kept (left empty).
- The days a report is kept on each system plan are six admin settings, `auth.deepResearchRetentionDays<Plan>`.
- An admission also records which price table it was quoted from (`price_table_snapshot_id`), a column beyond the written
  design that the lead approved.
- Account deletion removes a user's job charge rows.
- research-service can store four pause states, the money fields of a job and one row per paid call.
- The job sweeps read through indexes.

**No behaviour changes.** Nothing writes the new storage yet, and no backend path reads it. The web already knows how to show the new states.

## Why this order

PostgreSQL cannot use a new enum value in the transaction that adds it, and an older image cannot read a value it does not
know. So the values ship alone, one release before anything writes them, each with a rollback file.

## Deploy and go back

Migrations are additive and run by themselves. The two `restore_*` migrations drop a `rolled_back_*` helper table only
when it exists, and only a rollback file creates one; no forward migration does. The three new `research_jobs` indexes are
plain `CREATE INDEX`: writes to that table wait while they build. Its size on production was not checked, so land this at a
quiet hour. Going back one release needs nothing. Going back further, after rows use
the new values: [runbook](../11-runbooks/runbook-deep-research-storage-rollback.md).

## Left open

- The claim still walks past ended jobs through the `createdAt` index; that needs a query change.
- A plan created after the seeder ran has no answer to "may start" until the plan form asks for it.
- A charge row is deleted with its job. How long money records must outlive a report is decided before anything writes them.
