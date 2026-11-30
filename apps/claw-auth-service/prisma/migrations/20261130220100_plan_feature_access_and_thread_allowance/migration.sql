-- Feature access per plan, and the Thread allowance (ADR-242).
--
-- Rollout rule: nobody may be able to do less after this migration than before it, and nobody more
-- until an administrator changes a number. The one deliberate exception is a plan that has none of
-- the three older rules (made in the admin editor): it could not generate a Thread at all and the
-- owner requires that it can when its Thread state is ENABLED.
--
-- From here on the two Thread columns are the ONLY plan numbers that limit Thread generation. The
-- RESEARCH_MODE, JUDGE_MODE and CRITIC_REVIEW rules are not changed and keep limiting chat and the
-- labs exactly as before.

-- 1. The three feature states. NOT NULL DEFAULT 'ENABLED' backfills every existing plan. The two
-- Thread caps: NULL = no cap, 0 = none; both apply.
CREATE TYPE "PlanFeatureAccessState" AS ENUM ('ENABLED', 'LOCKED', 'HIDDEN');

ALTER TABLE "plans"
  ADD COLUMN "live_videos_access" "PlanFeatureAccessState" NOT NULL DEFAULT 'ENABLED',
  ADD COLUMN "highlights_access" "PlanFeatureAccessState" NOT NULL DEFAULT 'ENABLED',
  ADD COLUMN "thread_generation_access" "PlanFeatureAccessState" NOT NULL DEFAULT 'ENABLED',
  ADD COLUMN "max_thread_generations_per_month" INTEGER,
  ADD COLUMN "max_thread_generations_lifetime" INTEGER;

-- 2. What each plan allowed before: a Thread reserved one RESEARCH_MODE, one JUDGE_MODE and one
-- CRITIC_REVIEW run, so the tightest of the three was the limit. Read from the live rows, not from
-- the plan catalog, so an environment with its own numbers keeps them.
--   monthly  = the smallest of: a DISABLED rule 0; a LIMITED MONTH or BILLING_PERIOD limit as it
--              is; LIMITED WEEK x 6 and DAY x 31 (the most ISO weeks and days one month touches).
--   lifetime = the smallest LIMITED LIFETIME limit.
-- A plan with no such rule keeps NULL (no cap).
UPDATE "plans" AS p
SET "max_thread_generations_per_month" = bounds."monthly",
    "max_thread_generations_lifetime" = bounds."lifetime"
FROM (
  SELECT
    r."plan_id",
    MIN(
      CASE
        WHEN r."access_mode" = 'DISABLED' THEN 0
        WHEN r."access_mode" = 'LIMITED' AND r."window" IN ('MONTH', 'BILLING_PERIOD') THEN COALESCE(r."limit", 0)
        WHEN r."access_mode" = 'LIMITED' AND r."window" = 'WEEK' THEN COALESCE(r."limit", 0) * 6
        WHEN r."access_mode" = 'LIMITED' AND r."window" = 'DAY' THEN COALESCE(r."limit", 0) * 31
      END
    ) AS "monthly",
    MIN(
      CASE WHEN r."access_mode" = 'LIMITED' AND r."window" = 'LIFETIME' THEN COALESCE(r."limit", 0) END
    ) AS "lifetime"
  FROM "plan_feature_rules" AS r
  WHERE r."feature" IN ('RESEARCH_MODE', 'JUDGE_MODE', 'CRITIC_REVIEW')
  GROUP BY r."plan_id"
) AS bounds
WHERE p."id" = bounds."plan_id";

-- 3. Threads already generated count in the new meter, or everyone who used a Thread would get it
-- again (a Free user a second "lifetime" one). One THREAD_GENERATION run per Thread job that still
-- counted: delivered (CONSUMED) or running (RESERVED). It is a lifetime run when the old hold was
-- one. A job that was released or failed on our side counted nothing and gets no row.
INSERT INTO "feature_usage_records"
  ("id", "user_id", "plan_id", "feature", "window", "period_key", "request_id", "state", "reserved_at", "consumed_at")
SELECT
  'fur_threadgen_' || b."id",
  b."user_id",
  held."plan_id",
  'THREAD_GENERATION'::"PlanFeatureKey",
  CASE WHEN held."lifetime" THEN 'LIFETIME'::"PlanFeatureWindow" ELSE 'MONTH'::"PlanFeatureWindow" END,
  TO_CHAR(held."reserved_at", 'YYYY-MM'),
  b."request_id" || ':THREAD_GENERATION',
  CASE WHEN held."consumed" THEN 'CONSUMED'::"FeatureUsageState" ELSE 'RESERVED'::"FeatureUsageState" END,
  held."reserved_at",
  held."consumed_at"
FROM "thread_job_budgets" AS b
CROSS JOIN LATERAL (
  SELECT
    (ARRAY_AGG(f."plan_id" ORDER BY f."reserved_at"))[1] AS "plan_id",
    BOOL_OR(f."window" = 'LIFETIME') AS "lifetime",
    BOOL_OR(f."state" = 'CONSUMED') AS "consumed",
    MIN(f."reserved_at") AS "reserved_at",
    MAX(f."consumed_at") AS "consumed_at",
    COUNT(*) AS "holds"
  FROM "feature_usage_records" AS f
  WHERE f."id" = ANY (b."feature_reservation_ids")
    AND f."feature" IN ('RESEARCH_MODE', 'JUDGE_MODE', 'CRITIC_REVIEW')
    AND f."state" IN ('RESERVED', 'CONSUMED')
) AS held
WHERE held."holds" > 0
ON CONFLICT ("user_id", "feature", "request_id") DO NOTHING;

-- 4. A job running during the rollout: its old holds are given back (a Thread no longer counts
-- against the research, judge and critic rules) ...
UPDATE "feature_usage_records" AS f
SET "state" = 'RELEASED', "released_at" = CURRENT_TIMESTAMP
FROM "thread_job_budgets" AS b
WHERE b."status" = 'ACTIVE'
  AND f."id" = ANY (b."feature_reservation_ids")
  AND f."feature" IN ('RESEARCH_MODE', 'JUDGE_MODE', 'CRITIC_REVIEW')
  AND f."state" = 'RESERVED';

-- ... and every new row joins its budget, so closing the job consumes or returns it.
UPDATE "thread_job_budgets" AS b
SET "feature_reservation_ids" = ARRAY_APPEND(b."feature_reservation_ids", 'fur_threadgen_' || b."id")
WHERE EXISTS (SELECT 1 FROM "feature_usage_records" AS f WHERE f."id" = 'fur_threadgen_' || b."id")
  AND NOT ('fur_threadgen_' || b."id") = ANY (b."feature_reservation_ids");

-- 5. LIVE_USE becomes enforced. No backend checked it before, so a custom role people hold keeps
-- Live. System roles are left alone: their grants are the administrator's own choice (ADR-240).
INSERT INTO "role_permissions" ("id", "role_id", "permission", "created_at")
SELECT 'rp_liveuse_' || r."id", r."id", 'LIVE_USE', CURRENT_TIMESTAMP
FROM "roles" AS r
WHERE r."is_system" = FALSE
  AND EXISTS (SELECT 1 FROM "users" AS u WHERE u."role_id" = r."id")
ON CONFLICT ("role_id", "permission") DO NOTHING;
