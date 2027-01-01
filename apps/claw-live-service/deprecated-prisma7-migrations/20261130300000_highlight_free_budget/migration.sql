-- Free jobs have their own daily cap on what the platform pays (owner decision 2026-11-30), so each
-- platform cost row says whether it belongs to a Free job. The flag is on the row because a job row
-- is deleted while its costs stay. Additive: an older live-service keeps writing rows (false).
ALTER TABLE "highlight_provider_costs" ADD COLUMN "free_job" BOOLEAN NOT NULL DEFAULT false;

UPDATE "highlight_provider_costs" AS cost
   SET "free_job" = true
  FROM "highlight_jobs" AS job
 WHERE cost."job_id" = job."id" AND job."plan_slug" = 'free';

CREATE INDEX "highlight_provider_costs_free_job_created_at_idx"
    ON "highlight_provider_costs" ("free_job", "created_at");
