# claw-routing-service: deprecated Prisma 7 migrations

**REFERENCE ONLY. STRICT: never used, run, edited, added to or shipped**
([the rule](../../../rules/52-every-schema-ships-a-migration.md)).

- Current schema: [`contract.prisma`](../prisma/contract.prisma). Its first [migration](../prisma/migrations/app), `*_baseline`, is all of it.
- Last release with the old layout: `v1.367.4`. Older database: [runbook](../../../docs/11-runbooks/runbook-old-prisma-7-database.md).
- `20261031120000_media_output_modalities` added 5 rows to the model registry. A new database gets the same rows from the Prisma 8 baseline.
