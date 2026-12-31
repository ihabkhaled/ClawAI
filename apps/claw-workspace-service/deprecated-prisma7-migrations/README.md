# claw-workspace-service: deprecated Prisma 7 migrations

**REFERENCE ONLY. STRICT: never used, run, edited, added to or shipped**
([the rule](../../../rules/52-every-schema-ships-a-migration.md)).

- Current schema: [`contract.prisma`](../prisma/contract.prisma). Its first [migration](../prisma/migrations/app), `*_baseline`, is all of it.
- Last release with the old layout: `v1.367.4`. Older database: [runbook](../../../docs/11-runbooks/runbook-old-prisma-7-database.md).
- `20260424100000_add_sync_cadence_and_cursors` added the 12 default sync cadences. A new database gets the same rows from the Prisma 8 baseline.
