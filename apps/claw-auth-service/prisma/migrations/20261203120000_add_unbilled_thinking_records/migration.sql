-- Hidden model "thinking" tokens, recorded and never billed (ADR-267). A table of
-- its own so that no quota, credit or usage query can pick them up. Additive.
CREATE TABLE IF NOT EXISTS "unbilled_thinking_records" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "thinking_tokens" INTEGER NOT NULL,
  "estimated_cost_micro_usd" BIGINT,
  "context" TEXT NOT NULL,
  "answered" BOOLEAN NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "unbilled_thinking_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "unbilled_thinking_records_user_id_created_at_idx"
  ON "unbilled_thinking_records" ("user_id", "created_at");

CREATE INDEX IF NOT EXISTS "unbilled_thinking_records_created_at_idx"
  ON "unbilled_thinking_records" ("created_at");
