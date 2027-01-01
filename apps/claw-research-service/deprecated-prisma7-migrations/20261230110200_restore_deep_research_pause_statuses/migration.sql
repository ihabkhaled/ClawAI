-- Puts back the job states that scripts/rollback/20261230110200_restore_deep_research_pause_statuses.sql set aside.
-- Without that file there is nothing to do. It is its own migration because PostgreSQL cannot use an enum value in the
-- transaction that adds it. A job that is no longer waiting as that file left it is kept as it is.
DO $$ BEGIN
  IF to_regclass('"rolled_back_research_jobs"') IS NOT NULL THEN
    UPDATE "research_jobs" AS j
    SET "status" = s."status"::"ResearchJobStatus", "leaseToken" = s."leaseToken", "leaseUntil" = s."leaseUntil"
    FROM "rolled_back_research_jobs" AS s
    WHERE j."id" = s."jobId" AND j."status"::text = 'QUEUED' AND j."leaseToken" = 'rolled-back';
    DROP TABLE "rolled_back_research_jobs";
  END IF;
END $$;
