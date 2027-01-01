-- The money record of a Deep research job outlives its report. Additive for the jobs table: one nullable column and
-- its index, no row changes. The charge table is empty (nothing writes it yet), so its new foreign key is checked at once.

-- CreateEnum
CREATE TYPE "ResearchJobRemoval" AS ENUM ('OWNER', 'RETENTION', 'ACCOUNT');

-- AlterTable
ALTER TABLE "research_jobs" ADD COLUMN     "removal" "ResearchJobRemoval";

-- CreateIndex
CREATE INDEX "research_jobs_removal_settledAt_idx" ON "research_jobs"("removal", "settledAt");

-- DropForeignKey
ALTER TABLE "research_job_charges" DROP CONSTRAINT "research_job_charges_jobId_fkey";

-- AddForeignKey: a job that has charges can no longer be deleted, also not by an older image's retention sweep.
ALTER TABLE "research_job_charges" ADD CONSTRAINT "research_job_charges_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
