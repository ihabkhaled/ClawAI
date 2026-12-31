-- Highlight Studio spend reservations (billing, work package 4). Adds only: one enum and one table.
-- One row per reservation against a job's approved maximum, so a worker that crashes between
-- reserving and settling forgets nothing. No existing row is read or rewritten.

-- CreateEnum
CREATE TYPE "HighlightSpendKind" AS ENUM ('FIXED', 'MODEL');

-- CreateTable
CREATE TABLE "highlight_spend_reservations" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "HighlightSpendKind" NOT NULL,
    "reservation_key" TEXT NOT NULL,
    "active_key" TEXT,
    "generation" INTEGER NOT NULL,
    "reserved_micro_usd" BIGINT NOT NULL,
    "payg_reservation_id" TEXT,
    "counted_micro_usd" BIGINT,
    "settled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_spend_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "highlight_spend_reservations_active_key_key" ON "highlight_spend_reservations"("active_key");

-- CreateIndex
CREATE INDEX "highlight_spend_reservations_job_id_settled_at_idx" ON "highlight_spend_reservations"("job_id", "settled_at");

-- CreateIndex
CREATE INDEX "highlight_spend_reservations_settled_at_created_at_idx" ON "highlight_spend_reservations"("settled_at", "created_at");

-- AddForeignKey
ALTER TABLE "highlight_spend_reservations" ADD CONSTRAINT "highlight_spend_reservations_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks Prisma cannot express. A row is open (an active key, nothing counted) or settled (neither).
ALTER TABLE "highlight_spend_reservations" ADD CONSTRAINT "highlight_spend_reservations_amounts_check" CHECK ("reserved_micro_usd" >= 0 AND ("counted_micro_usd" IS NULL OR "counted_micro_usd" >= 0) AND "generation" >= 0);

ALTER TABLE "highlight_spend_reservations" ADD CONSTRAINT "highlight_spend_reservations_state_check" CHECK (("settled_at" IS NULL AND "active_key" IS NOT NULL AND "counted_micro_usd" IS NULL) OR ("settled_at" IS NOT NULL AND "active_key" IS NULL AND "counted_micro_usd" IS NOT NULL));
