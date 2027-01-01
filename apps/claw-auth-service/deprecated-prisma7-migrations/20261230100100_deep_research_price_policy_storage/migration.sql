-- Storage for a versioned Deep research price policy. Additive only: every new column is nullable with no default,
-- so every row written before this migration stays exactly as it was and is still decided by the existing rules.
-- Nothing reads or writes any of it in this release.
--
--   plans                              two facts per plan, filled on the system plans by
--                                      prisma/seeders/plan-deep-research-access.seeder.cjs (only where NULL)
--   deep_research_admissions           the terms frozen for one admission
--   deep_research_admission_lines      the priced parts of an admission
--   deep_research_budget_extensions    top-ups of a running job
--
-- The CHECK constraints at the end hold the bounds in the database too: Prisma does not model them.

-- CreateEnum
CREATE TYPE "DeepResearchExtensionState" AS ENUM ('PENDING', 'APPLIED', 'REFUSED');

-- AlterTable
ALTER TABLE "plans" ADD COLUMN     "deep_research_retention_days" INTEGER,
ADD COLUMN     "deep_research_start_allowed" BOOLEAN;

-- AlterTable
ALTER TABLE "deep_research_admissions" ADD COLUMN     "accepted_ceiling_micro_usd" BIGINT,
ADD COLUMN     "cancel_terms_language" VARCHAR(16),
ADD COLUMN     "cancel_terms_version" VARCHAR(64),
ADD COLUMN     "cancelled_at" TIMESTAMP(3),
ADD COLUMN     "finalization_reserve_micro_usd" BIGINT,
ADD COLUMN     "full_price_bps" INTEGER,
ADD COLUMN     "grant_period_key" VARCHAR(32),
ADD COLUMN     "gross_margin_bps" INTEGER,
ADD COLUMN     "keep_micro_usd" BIGINT,
ADD COLUMN     "max_cost_micro_usd" BIGINT,
ADD COLUMN     "price_formula" VARCHAR(32),
ADD COLUMN     "price_policy_version" INTEGER,
ADD COLUMN     "price_table_snapshot_id" VARCHAR(64),
ADD COLUMN     "refund_threshold_bps" INTEGER,
ADD COLUMN     "second_ceiling_micro_usd" BIGINT,
ADD COLUMN     "settle_reason" VARCHAR(40),
ADD COLUMN     "success_coverage_bps" INTEGER;

-- CreateTable
CREATE TABLE "deep_research_admission_lines" (
    "id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "line_key" VARCHAR(40) NOT NULL,
    "price_micro_usd" BIGINT NOT NULL,
    "planned_units" INTEGER NOT NULL,
    "used_cost_micro_usd" BIGINT,
    "ran" BOOLEAN,
    "used_micro_usd" BIGINT,
    "done_units" INTEGER,
    "charged_micro_usd" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deep_research_admission_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deep_research_budget_extensions" (
    "id" TEXT NOT NULL,
    "admission_id" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "sequence" INTEGER NOT NULL,
    "approval_key" VARCHAR(200) NOT NULL,
    "pause_id" VARCHAR(64),
    "add_micro_usd" BIGINT NOT NULL,
    "expected_total_micro_usd" BIGINT NOT NULL,
    "credit_request_id" VARCHAR(220) NOT NULL,
    "state" "DeepResearchExtensionState" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "deep_research_budget_extensions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "deep_research_admission_lines_admission_id_attempt_line_key_key" ON "deep_research_admission_lines"("admission_id", "attempt", "line_key");

-- CreateIndex
CREATE UNIQUE INDEX "deep_research_budget_extensions_credit_request_id_key" ON "deep_research_budget_extensions"("credit_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "deep_research_budget_extensions_admission_id_attempt_approv_key" ON "deep_research_budget_extensions"("admission_id", "attempt", "approval_key");

-- CreateIndex
CREATE UNIQUE INDEX "deep_research_budget_extensions_admission_id_attempt_sequen_key" ON "deep_research_budget_extensions"("admission_id", "attempt", "sequence");

-- AddForeignKey
ALTER TABLE "deep_research_admission_lines" ADD CONSTRAINT "deep_research_admission_lines_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "deep_research_admissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deep_research_budget_extensions" ADD CONSTRAINT "deep_research_budget_extensions_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "deep_research_admissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bounds (not modelled by Prisma). Every existing row has NULL in these columns and passes.
ALTER TABLE "plans"
  ADD CONSTRAINT "plans_deep_research_retention_bounds"
    CHECK ("deep_research_retention_days" IS NULL OR "deep_research_retention_days" BETWEEN 0 AND 3650);

ALTER TABLE "deep_research_admissions"
  ADD CONSTRAINT "deep_research_admissions_policy_bounds" CHECK (
    ("price_policy_version" IS NULL OR "price_policy_version" >= 1)
    AND ("gross_margin_bps" IS NULL OR "gross_margin_bps" BETWEEN 1 AND 9999)
    AND ("refund_threshold_bps" IS NULL OR "refund_threshold_bps" BETWEEN 0 AND 10000)
    AND ("full_price_bps" IS NULL OR "full_price_bps" BETWEEN 0 AND 10000)
    AND ("success_coverage_bps" IS NULL OR "success_coverage_bps" BETWEEN 0 AND 10000)
  ),
  ADD CONSTRAINT "deep_research_admissions_money_bounds" CHECK (
    ("max_cost_micro_usd" IS NULL OR "max_cost_micro_usd" >= 0)
    AND ("finalization_reserve_micro_usd" IS NULL OR "finalization_reserve_micro_usd" >= 0)
    AND ("accepted_ceiling_micro_usd" IS NULL OR "accepted_ceiling_micro_usd" >= 0)
    AND ("second_ceiling_micro_usd" IS NULL OR "second_ceiling_micro_usd" >= 0)
    AND ("keep_micro_usd" IS NULL OR "keep_micro_usd" >= 0)
  );

ALTER TABLE "deep_research_admission_lines"
  ADD CONSTRAINT "deep_research_admission_lines_bounds" CHECK (
    "price_micro_usd" >= 0
    AND "planned_units" >= 0
    AND ("used_cost_micro_usd" IS NULL OR "used_cost_micro_usd" >= 0)
    AND ("used_micro_usd" IS NULL OR "used_micro_usd" >= 0)
    AND ("done_units" IS NULL OR "done_units" >= 0)
    AND ("charged_micro_usd" IS NULL OR "charged_micro_usd" >= 0)
  );

ALTER TABLE "deep_research_budget_extensions"
  ADD CONSTRAINT "deep_research_budget_extensions_bounds" CHECK (
    "sequence" >= 1 AND "add_micro_usd" > 0 AND "expected_total_micro_usd" > 0
  );
