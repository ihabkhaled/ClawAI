-- Only for a database still on Prisma 7: once Prisma 8 has signed it, forgetting the migration does not run it again
-- (docs/11-runbooks/runbook-prisma-8-migration.md).
-- For research-service (API and worker) going back to an image from before the job states PAUSED_BUDGET, EXTENDING,
-- PAUSED_OWNER and WAITING_REMOTE. The release just before the one that first writes them knows them and needs nothing.
-- A person runs it, once the older image is up: docs/11-runbooks/runbook-deep-research-storage-rollback.md.
-- scripts/deploy-prod.sh names it and never runs it.
-- That image's Prisma client refuses a whole query when one row holds a state it does not know: a user's job list fails.
--
-- Such a job shows as waiting (QUEUED) under a lease no worker can take, so the older image never runs it, ends it or
-- settles it, and its money stays where it is. The real state waits in a "rolled_back_" table. While it waits, the job
-- counts against its owner's and the platform's queue limits. Nothing is deleted. The migration is forgotten, so the
-- next release runs it again: it puts the states back and drops the table.
-- Safe to run twice, and when the migration never ran. Values are compared as text: they may not exist.
CREATE TABLE IF NOT EXISTS "rolled_back_research_jobs" (
  "jobId" TEXT PRIMARY KEY REFERENCES "research_jobs"("id") ON DELETE CASCADE,
  "status" TEXT NOT NULL,
  "leaseToken" TEXT,
  "leaseUntil" TIMESTAMP(3)
);
WITH "aside" AS (
  INSERT INTO "rolled_back_research_jobs" ("jobId", "status", "leaseToken", "leaseUntil")
  SELECT "id", "status"::text, "leaseToken", "leaseUntil" FROM "research_jobs"
  WHERE "status"::text IN ('PAUSED_BUDGET', 'EXTENDING', 'PAUSED_OWNER', 'WAITING_REMOTE')
  ON CONFLICT ("jobId") DO UPDATE SET
    "status" = EXCLUDED."status", "leaseToken" = EXCLUDED."leaseToken", "leaseUntil" = EXCLUDED."leaseUntil"
  RETURNING "jobId"
)
UPDATE "research_jobs" AS j
SET "status" = 'QUEUED', "leaseToken" = 'rolled-back', "leaseUntil" = '9999-12-31 00:00:00'
FROM "aside" WHERE j."id" = "aside"."jobId";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261230110200_restore_deep_research_pause_statuses';
