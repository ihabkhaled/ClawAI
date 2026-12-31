-- Plan credit and money limit as shares of the price. Additive; nobody's credit or limit changes by this migration.
ALTER TABLE "plan_price_versions"
  ADD COLUMN "credit_percent_bps" INTEGER,
  ADD COLUMN "cost_limit_percent_bps" INTEGER,
  ADD COLUMN "monthly_base_minor" INTEGER;

ALTER TABLE "plans" ADD COLUMN "cost_limit_percent_bps" INTEGER;
ALTER TABLE "plans" ADD CONSTRAINT "plans_price_shares_check" CHECK (
  "cost_limit_percent_bps" IS NULL
  OR ("cost_limit_percent_bps" BETWEEN 0 AND 10000 AND "payg_credit_percent_bps" + "cost_limit_percent_bps" <= 10000)
);

ALTER TABLE "user_plan_assignments" ADD COLUMN "plan_price_version_id" TEXT;
ALTER TABLE "user_plan_assignments" ADD CONSTRAINT "user_plan_assignments_plan_price_version_id_fkey"
  FOREIGN KEY ("plan_price_version_id") REFERENCES "plan_price_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "user_credit_wallets" ADD COLUMN "period_grant_price_version_id" TEXT;

-- Today's rate on every version. The monthly base of the version on sale is today's monthly price; of a retired
-- one, the monthly price published with it or last before it; a plan with no monthly price grants nothing.
UPDATE "plan_price_versions" AS v
SET "credit_percent_bps" = p."payg_credit_percent_bps",
    "monthly_base_minor" = COALESCE(
      CASE WHEN v."is_active" THEN (
        SELECT m."amount_minor" FROM "plan_price_versions" AS m
        WHERE m."plan_id" = v."plan_id" AND m."billing_interval" = 'MONTHLY' AND m."is_active"
      ) WHEN v."billing_interval" = 'MONTHLY' THEN v."amount_minor" ELSE (
        SELECT m."amount_minor" FROM "plan_price_versions" AS m
        WHERE m."plan_id" = v."plan_id" AND m."billing_interval" = 'MONTHLY' AND m."created_at" <= v."created_at"
        ORDER BY m."created_at" DESC, m."version" DESC LIMIT 1
      ) END,
      (
        SELECT m."amount_minor" FROM "plan_price_versions" AS m
        WHERE m."plan_id" = v."plan_id" AND m."billing_interval" = 'MONTHLY' AND m."is_active"
      ),
      0
    )
FROM "plans" AS p
WHERE p."id" = v."plan_id";

UPDATE "user_plan_assignments" AS a
SET "plan_price_version_id" = v."id"
FROM "plan_price_versions" AS v
WHERE a."status" = 'ACTIVE' AND v."plan_id" = a."plan_id" AND v."billing_interval" = 'MONTHLY' AND v."is_active";

-- A grant already made this period keeps the rate it was made at.
UPDATE "user_credit_wallets" AS w
SET "period_grant_price_version_id" = a."plan_price_version_id"
FROM "user_plan_assignments" AS a
WHERE a."user_id" = w."user_id" AND a."status" = 'ACTIVE' AND a."plan_id" = w."period_grant_plan_id"
  AND (a."entitlement_valid_until" IS NULL OR a."entitlement_valid_until" > NOW());
