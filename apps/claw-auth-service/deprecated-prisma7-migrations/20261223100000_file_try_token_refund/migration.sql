-- ADR-319: the model tokens of a file try that failed on our side are given back.
-- Only additions, and no enum gains a value: the previous release names its columns and tables, never reads these, and
-- reads and writes every row as before. A hold row without the new columns behaves as it did.

-- Why a hold was released, and where the refund of its try stands (plain text, not enums, so nothing is read wrongly).
ALTER TABLE "feature_usage_records"
  ADD COLUMN "release_code" TEXT,
  ADD COLUMN "try_refund_state" TEXT,
  ADD COLUMN "try_refund_at" TIMESTAMP(3),
  ADD COLUMN "try_refund_attempts" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "feature_usage_records_try_refund_state_released_at_idx"
  ON "feature_usage_records"("try_refund_state", "released_at");

-- The tokens given back, so the usage page can say so. `total_tokens` stays the net figure the quota reads.
ALTER TABLE "token_usage_ledger" ADD COLUMN "refunded_tokens" INTEGER NOT NULL DEFAULT 0;

-- One row per model call of a file try: what the quota counted, and in which day, week and month.
CREATE TABLE "token_call_charges" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "charge_id" VARCHAR(200) NOT NULL,
  "input_tokens" INTEGER NOT NULL,
  "output_tokens" INTEGER NOT NULL,
  "total_tokens" INTEGER NOT NULL,
  "ledger_date" TEXT NOT NULL,
  "day_key" TEXT NOT NULL,
  "week_key" TEXT NOT NULL,
  "month_key" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "refunded_at" TIMESTAMP(3),

  CONSTRAINT "token_call_charges_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "token_call_charges_user_id_charge_id_idx" ON "token_call_charges"("user_id", "charge_id");
CREATE INDEX "token_call_charges_created_at_idx" ON "token_call_charges"("created_at");
