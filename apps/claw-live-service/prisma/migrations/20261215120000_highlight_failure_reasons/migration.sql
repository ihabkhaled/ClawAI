-- ADR-305: the named reasons a Highlight job failed, beside the one headline `failure_code`.
-- Additive only: one nullable JSONB column, no data, no default. The highlight worker role's
-- UPDATE grant on it comes from HIGHLIGHT_WORKER_JOB_COLUMNS (applied at boot).

-- AlterTable
ALTER TABLE "highlight_jobs" ADD COLUMN "failure_reasons" JSONB;
