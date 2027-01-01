-- Billing starts when the work starts (owner 2026-12-10), and delivered usage is collected however
-- long an outage lasts. Additive only: nothing existing is rewritten or charged again.

-- AlterTable
ALTER TABLE "live_processing_runs" ADD COLUMN "last_work_at" TIMESTAMP(3),
ADD COLUMN "working_since" TIMESTAMP(3);

-- CreateEnum
CREATE TYPE "LiveOwedOutcome" AS ENUM ('COLLECTED', 'WAIVED', 'NOTHING_DUE');

-- CreateTable
CREATE TABLE "live_owed_charges" (
    "charge_key" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "workflow" TEXT,
    "session_id" TEXT,
    "run_id" TEXT,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "usage_month" TEXT,
    "micro_usd" BIGINT,
    "paid_approved" BOOLEAN NOT NULL DEFAULT false,
    "cap_left_micro_usd" BIGINT,
    "reservation_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL,
    "released_seen_at" TIMESTAMP(3),
    "settled_at" TIMESTAMP(3),
    "outcome" "LiveOwedOutcome",
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "live_owed_charges_pkey" PRIMARY KEY ("charge_key")
);

-- CreateIndex
CREATE INDEX "live_owed_charges_settled_at_next_attempt_at_idx" ON "live_owed_charges"("settled_at", "next_attempt_at");

-- CreateIndex
CREATE INDEX "live_owed_charges_user_id_idx" ON "live_owed_charges"("user_id");
