-- Highlight Studio: a tombstone keeps why the deleted job failed, so a job that failed because of
-- our error stays outside the monthly plan limit after it is deleted. Additive and nullable: an
-- existing tombstone reads as "did not fail" and keeps counting.
ALTER TABLE "highlight_tombstones" ADD COLUMN "failure_code" TEXT;
