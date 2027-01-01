-- Four job states, alone in their own migration (PostgreSQL cannot use an enum value in the transaction that adds it).
-- Nothing writes them in this release: they land before the first job that uses them, so an older image that a failed
-- deployment goes back to can already read one. For going back further:
-- scripts/rollback/20261230110200_restore_deep_research_pause_statuses.sql.
ALTER TYPE "ResearchJobStatus" ADD VALUE IF NOT EXISTS 'PAUSED_BUDGET';
ALTER TYPE "ResearchJobStatus" ADD VALUE IF NOT EXISTS 'EXTENDING';
ALTER TYPE "ResearchJobStatus" ADD VALUE IF NOT EXISTS 'PAUSED_OWNER';
ALTER TYPE "ResearchJobStatus" ADD VALUE IF NOT EXISTS 'WAITING_REMOTE';
