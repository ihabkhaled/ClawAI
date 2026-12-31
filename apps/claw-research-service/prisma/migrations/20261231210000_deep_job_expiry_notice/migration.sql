-- When a job owner was told that the report is close to its delete date. Additive and nullable, so the release before
-- this one runs unchanged on the new column.
ALTER TABLE "research_jobs" ADD COLUMN "expiryNoticeAt" TIMESTAMP(3);
