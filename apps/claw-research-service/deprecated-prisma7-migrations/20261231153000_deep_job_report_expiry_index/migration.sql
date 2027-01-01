-- Each Deep research report is deleted and refused by its own date: the cleanup and the dating step search by it.
-- CreateIndex
CREATE INDEX "research_jobs_reportExpiresAt_idx" ON "research_jobs"("reportExpiresAt");
