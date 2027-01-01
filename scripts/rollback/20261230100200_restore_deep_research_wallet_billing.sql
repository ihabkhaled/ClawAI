-- Only for a database still on Prisma 7: once Prisma 8 has signed it, forgetting the migration does not run it again
-- (docs/11-runbooks/runbook-prisma-8-migration.md).
-- For auth-service going back to an image from before the WALLET billing value. The release just before the one that
-- first writes it knows the value and needs nothing. A person runs it, once the older image is up:
-- docs/11-runbooks/runbook-deep-research-storage-rollback.md. scripts/deploy-prod.sh names it and never runs it.
-- That image's Prisma client cannot read a row that holds a value it does not know.
--
-- Only finished admissions whose refund is already recorded are changed: the older image shows them as EXEMPT, the one
-- kind for which a repeated settlement moves no money and takes no slot, and the real value waits in a "rolled_back_"
-- table. An admission still open or still owed money is LEFT as WALLET on purpose: the older image answers 500 for it,
-- the job stays owed, and it settles correctly after the release goes forward again. Nothing is deleted.
-- The migration is forgotten, so the next release runs it again: it puts the values back and drops the table.
-- Safe to run twice, and when the migration never ran. Values are compared as text: they may not exist.
CREATE TABLE IF NOT EXISTS "rolled_back_deep_research_admissions" (
  "admission_id" TEXT PRIMARY KEY REFERENCES "deep_research_admissions"("id") ON DELETE CASCADE,
  "attempt" INTEGER NOT NULL
);
WITH "aside" AS (
  INSERT INTO "rolled_back_deep_research_admissions" ("admission_id", "attempt")
  SELECT "id", "attempt" FROM "deep_research_admissions"
  WHERE "billing"::text = 'WALLET'
    AND "state"::text IN ('CONSUMED', 'RELEASED')
    AND "refunded_micro_usd" IS NOT NULL
  ON CONFLICT ("admission_id") DO UPDATE SET "attempt" = EXCLUDED."attempt"
  RETURNING "admission_id"
)
UPDATE "deep_research_admissions" AS a SET "billing" = 'EXEMPT' FROM "aside" WHERE a."id" = "aside"."admission_id";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261230100200_restore_deep_research_wallet_billing';
