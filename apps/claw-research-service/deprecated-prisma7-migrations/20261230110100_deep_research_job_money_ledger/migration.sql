-- The money ledger of one Deep research job, and the pause and report-retention columns. Additive only: every new
-- column is nullable or has a constant default, so every job written before this migration keeps its values and is
-- still run and settled by the existing rules. Nothing reads or writes any of it in this release.

-- CreateEnum
CREATE TYPE "ResearchBudgetChoice" AS ENUM ('ASK', 'FINISH', 'CONTINUE_TO_SECOND_LIMIT');

-- CreateEnum
CREATE TYPE "ResearchChargeStatus" AS ENUM ('HELD', 'SETTLED', 'RELEASED', 'UNKNOWN');

-- AlterTable
ALTER TABLE "research_jobs" ADD COLUMN     "budgetChoice" "ResearchBudgetChoice",
ADD COLUMN     "decisionDeadlineAt" TIMESTAMP(3),
ADD COLUMN     "finalizationReserveMicroUsd" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "heldMicroUsd" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "pauseId" TEXT,
ADD COLUMN     "pauseReason" TEXT,
ADD COLUMN     "pauseRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pausedAt" TIMESTAMP(3),
ADD COLUMN     "pricePolicyVersion" INTEGER,
ADD COLUMN     "reportExpiresAt" TIMESTAMP(3),
ADD COLUMN     "reportRetentionDays" INTEGER,
ADD COLUMN     "reportRevision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "secondMaxCostMicroUsd" BIGINT;

-- CreateTable
CREATE TABLE "research_job_charges" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "lineKey" TEXT,
    "status" "ResearchChargeStatus" NOT NULL DEFAULT 'HELD',
    "fromReserve" BOOLEAN NOT NULL DEFAULT false,
    "maxMicroUsd" BIGINT NOT NULL,
    "costMicroUsd" BIGINT,
    "vendorRequestId" TEXT,
    "cancelEpoch" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "research_job_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "research_job_charges_status_createdAt_idx" ON "research_job_charges"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "research_job_charges_jobId_operationId_key" ON "research_job_charges"("jobId", "operationId");

-- AddForeignKey
ALTER TABLE "research_job_charges" ADD CONSTRAINT "research_job_charges_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bounds (not modelled by Prisma). Every existing row holds the defaults and passes.
ALTER TABLE "research_jobs"
  ADD CONSTRAINT "research_jobs_ledger_bounds" CHECK (
    "heldMicroUsd" >= 0
    AND "finalizationReserveMicroUsd" >= 0
    AND ("reportRetentionDays" IS NULL OR "reportRetentionDays" >= 0)
    AND ("secondMaxCostMicroUsd" IS NULL OR "secondMaxCostMicroUsd" >= 0)
  );

ALTER TABLE "research_job_charges"
  ADD CONSTRAINT "research_job_charges_bounds" CHECK (
    "maxMicroUsd" >= 0 AND ("costMicroUsd" IS NULL OR "costMicroUsd" >= 0)
  );
