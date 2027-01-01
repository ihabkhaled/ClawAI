-- The money cap of one included Deep research job, per plan, and the budget a user may buy a job with (ADR-311).
--
-- 1. plans.deep_research_max_cost_micro_usd_per_job: the most one INCLUDED job may spend on search and page
--    reading, micro-USD. NULL = the plan sets none (the research-service bounds row, if any, is the fallback).
--    Held to the same bounds as the per-plan overage price so a typo cannot make a job free or absurd.
-- 2. The seven system plans get the owner's numbers (2026-12-18). Only a row that is still NULL is touched, so a
--    number an administrator has already typed is never overwritten.
-- 3. Unlimited gets 50 jobs a month (owner, 2026-12-18) only while it is still NULL (= no cap).
-- 4. deep_research_admissions.budget_micro_usd (and the margin frozen with it in budget_margin_bps): the budget a user bought one job with; NULL for every row that
--    exists today (flat price, included, exempt), which therefore settles exactly as before.
ALTER TABLE "plans"
  ADD COLUMN "deep_research_max_cost_micro_usd_per_job" INTEGER,
  ADD CONSTRAINT "plans_deep_research_max_cost_bounds"
    CHECK ("deep_research_max_cost_micro_usd_per_job" IS NULL
      OR "deep_research_max_cost_micro_usd_per_job" BETWEEN 100000 AND 50000000);

UPDATE "plans" AS p
SET "deep_research_max_cost_micro_usd_per_job" = v."cap"
FROM (
  VALUES
    ('free', 1000000),
    ('starter', 1000000),
    ('plus', 1500000),
    ('pro', 2000000),
    ('team', 3000000),
    ('scale', 5000000),
    ('unlimited', 10000000)
) AS v("slug", "cap")
WHERE p."slug" = v."slug"
  AND p."deep_research_max_cost_micro_usd_per_job" IS NULL;

UPDATE "plans"
SET "deep_research_jobs_per_month" = 50
WHERE "slug" = 'unlimited'
  AND "deep_research_jobs_per_month" IS NULL;

ALTER TABLE "deep_research_admissions"
  ADD COLUMN "budget_micro_usd" BIGINT,
  ADD COLUMN "budget_margin_bps" INTEGER;
