-- The Deep research allowance on a plan: jobs per UTC month, and how much work one job may do.
--
-- Rollout rule: nothing becomes available to anyone through this migration alone. The feature is
-- dark behind its own switch; these columns only say what each plan will get once it is on.
--   jobs per month: NULL = no cap, 0 = none.
--   job size:       STANDARD or LARGE.
-- Every existing plan, including custom ones, first lands on 0 and STANDARD (off until an
-- administrator decides). Then the seven system plans are set by slug, and only a row that is still
-- exactly that default is touched, so a number somebody has already set is never overwritten.

CREATE TYPE "DeepResearchJobSize" AS ENUM ('STANDARD', 'LARGE');

ALTER TABLE "plans"
  ADD COLUMN "deep_research_jobs_per_month" INTEGER DEFAULT 0,
  ADD COLUMN "deep_research_job_size" "DeepResearchJobSize" NOT NULL DEFAULT 'STANDARD';

UPDATE "plans" AS p
SET "deep_research_jobs_per_month" = v."jobs",
    "deep_research_job_size" = v."size"::"DeepResearchJobSize"
FROM (
  VALUES
    ('free', 5, 'STANDARD'),
    ('starter', 10, 'STANDARD'),
    ('plus', 15, 'STANDARD'),
    ('pro', 20, 'STANDARD'),
    ('team', 25, 'LARGE'),
    ('scale', 30, 'LARGE'),
    ('unlimited', NULL::INTEGER, 'LARGE')
) AS v("slug", "jobs", "size")
WHERE p."slug" = v."slug"
  AND p."deep_research_jobs_per_month" = 0
  AND p."deep_research_job_size" = 'STANDARD';
