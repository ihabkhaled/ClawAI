-- Deep research admissions (ADR-307): the memory behind idempotent admit and settle. Additive only.
DO $$ BEGIN
  CREATE TYPE "DeepResearchAdmissionBilling" AS ENUM ('INCLUDED', 'PAID', 'EXEMPT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "DeepResearchAdmissionState" AS ENUM ('QUOTED', 'PENDING', 'ACTIVE', 'CONSUMED', 'RELEASED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "deep_research_admissions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "request_id" VARCHAR(200) NOT NULL,
    "billing" "DeepResearchAdmissionBilling" NOT NULL,
    "state" "DeepResearchAdmissionState" NOT NULL DEFAULT 'PENDING',
    "period_key" TEXT NOT NULL,
    "size" VARCHAR(16) NOT NULL DEFAULT 'STANDARD',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "tombstone" BOOLEAN NOT NULL DEFAULT false,
    "price_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "charged_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "refunded_micro_usd" BIGINT,
    "feature_usage_id" TEXT,
    "credit_request_id" VARCHAR(220),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMP(3),

    CONSTRAINT "deep_research_admissions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "deep_research_admissions_user_id_request_id_key"
  ON "deep_research_admissions"("user_id", "request_id");
CREATE INDEX IF NOT EXISTS "deep_research_admissions_user_id_period_key_state_idx"
  ON "deep_research_admissions"("user_id", "period_key", "state");

DO $$ BEGIN
  ALTER TABLE "deep_research_admissions"
    ADD CONSTRAINT "deep_research_admissions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
