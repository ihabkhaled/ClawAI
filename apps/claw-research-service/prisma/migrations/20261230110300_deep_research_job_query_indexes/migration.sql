-- Indexes for the sweeps that read the whole job table on a profile with 10,000 jobs, almost all ended:
--   stage, createdAt          the sweep of starts nobody finished
--   settledAt, finishedAt     ended jobs still owed a settlement (sweep and gauge)
--   finishedAt                the retention sweep, and the age of the oldest owed settlement
-- Additive. An older image ignores them. The list and the claim already read through an index.
CREATE INDEX "research_jobs_stage_createdAt_idx" ON "research_jobs"("stage", "createdAt");
CREATE INDEX "research_jobs_settledAt_finishedAt_idx" ON "research_jobs"("settledAt", "finishedAt");
CREATE INDEX "research_jobs_finishedAt_idx" ON "research_jobs"("finishedAt");
