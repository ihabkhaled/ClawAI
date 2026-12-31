# Runbook: connector-service goes back past the media model kinds

**When:** connector-service is put back to an image from before 2026-12-24 (the release that added the model kinds `IMAGE`, `VIDEO`,
`TRANSCRIPTION` and `DECISION`), and a model sync ran on the newer release.

This SQL file is only for a database that Prisma 8 has not signed. Do not run it on a signed one
([Prisma 8 runbook](runbook-prisma-8-migration.md#going-back)).

**What you see:** the model lists fail, and the service log says `Value 'IMAGE' not found in enum 'ModelKind'`. The deployer prints
`THE OLDER IMAGE CANNOT READ the rows` with the file's name. It never runs the file.

**What to do,** once the older container is up (`<newer commit>` is the release you left):

```bash
git show <newer commit>:scripts/rollback/20261224120100_restore_media_model_kinds.sql \
  | docker exec -i claw-pg-connector psql -U claw -d claw_connectors -1 -v ON_ERROR_STOP=1
```

Use the names in the production `.env` if `PG_CONNECTOR_*` change them. It is one transaction, is safe to run twice and needs no restart.

**What it does:** such a model shows as `TOOL`, which the older image keeps out of chat. The real kind waits in a `rolled_back_*` table.
Nothing is deleted. The next release puts the kinds back by itself (migration `20261224120100_restore_media_model_kinds`), except for a
model whose kind changed in the meantime.

Why the values and the rows are two migrations: PostgreSQL cannot use an enum value in the transaction that adds it. The check is
`tools/__tests__/rollback-sql.test.mjs`.
