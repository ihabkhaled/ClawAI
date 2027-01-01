-- Retention hid a Deep research job but left the question, evidence and error of its research run. Wipe them for every
-- job already removed. Idempotent, data only, and an older image reads the empty values without trouble.
UPDATE "research_runs" AS run
SET "intent" = '', "bundle" = '{}'::jsonb, "errorMessage" = NULL
FROM "research_jobs" AS job
WHERE job."runId" = run."id"
  AND job."deletedAt" IS NOT NULL
  AND (run."intent" <> '' OR run."bundle" <> '{}'::jsonb OR run."errorMessage" IS NOT NULL);
