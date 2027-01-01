-- Deep research limits have one source of truth (the registry's job sizes). The platform-wide per-job caps and the
-- plan-row caps now default to the code ceilings, so an untouched default never clamps below a size's own numbers.
-- Column defaults only: no existing row is rewritten, so every value an admin saved stays exactly as saved. A config
-- row nobody saved (updatedBy IS NULL) is read as the ceilings by the service.
ALTER TABLE "research_job_configs" ALTER COLUMN "maxQueriesPerJob" SET DEFAULT 1000;
ALTER TABLE "research_job_configs" ALTER COLUMN "maxPagesPerJob" SET DEFAULT 5000;
ALTER TABLE "research_job_configs" ALTER COLUMN "maxMinutesPerJob" SET DEFAULT 180;
ALTER TABLE "research_job_plan_limits" ALTER COLUMN "maxQueries" SET DEFAULT 1000;
ALTER TABLE "research_job_plan_limits" ALTER COLUMN "maxPages" SET DEFAULT 5000;
ALTER TABLE "research_job_plan_limits" ALTER COLUMN "maxMinutes" SET DEFAULT 180;
