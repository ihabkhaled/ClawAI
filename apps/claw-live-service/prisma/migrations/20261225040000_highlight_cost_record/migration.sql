-- Highlight vendor costs are sent to auth-service's monthly money limit (rule 28, 46). Additive and idempotent.
-- No backfill: the column is added as false, so every row that exists now stays out, and only then does the
-- default become true for rows written from this release on. Neither step rewrites the table.
ALTER TABLE "highlight_provider_costs"
  ADD COLUMN IF NOT EXISTS "platform_record_due" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "platform_recorded_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "platform_record_claimed_until" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "platform_record_skip" TEXT,
  ADD COLUMN IF NOT EXISTS "platform_credit_covered_micro_usd" BIGINT;

ALTER TABLE "highlight_provider_costs" ALTER COLUMN "platform_record_due" SET DEFAULT true;

CREATE INDEX IF NOT EXISTS "highlight_provider_costs_platform_record_due_created_at_idx"
  ON "highlight_provider_costs" ("platform_record_due", "created_at");
