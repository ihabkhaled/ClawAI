-- How long the report of one job is kept, copied from the plan when the job starts. NULL on every existing row.
-- AlterTable
ALTER TABLE "deep_research_admissions" ADD COLUMN "report_retention_days" INTEGER;

ALTER TABLE "deep_research_admissions"
  ADD CONSTRAINT "deep_research_admissions_retention_bounds"
  CHECK ("report_retention_days" IS NULL OR "report_retention_days" BETWEEN 0 AND 3650);
