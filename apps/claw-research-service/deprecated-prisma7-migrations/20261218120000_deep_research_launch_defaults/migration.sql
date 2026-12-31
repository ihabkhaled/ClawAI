-- Launch defaults of the Deep research platform config (column defaults only).
-- A new config row now starts at 3 jobs at once and a platform monthly cap of 325 USD (325000000 micro-USD).
-- No existing row is rewritten, so every value an admin saved, and the numbers already set on production, stay as they are.
ALTER TABLE "research_job_configs" ALTER COLUMN "maxConcurrentJobs" SET DEFAULT 3;
ALTER TABLE "research_job_configs" ALTER COLUMN "platformMonthlyBudgetMicroUsd" SET DEFAULT 325000000;
