-- Deep research "Admins only" state, the worker's last sign of life and who started a job. Additive and idempotent:
-- every column is defaulted or nullable, no row is rewritten, and a service version that does not know them keeps working
-- (`enabled` still means "on for everyone").
ALTER TABLE "research_job_configs" ADD COLUMN IF NOT EXISTS "adminPreview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "research_job_configs" ADD COLUMN IF NOT EXISTS "workerSeenAt" TIMESTAMP(3);
ALTER TABLE "research_jobs" ADD COLUMN IF NOT EXISTS "startedByAdmin" BOOLEAN NOT NULL DEFAULT false;
