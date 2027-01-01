-- Background research: academic platform requests are counted, and a finished job may carry a
-- model-written report. Additive, non-destructive.
ALTER TABLE "research_jobs" ADD COLUMN "platformCalls" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "research_jobs" ADD COLUMN "report" JSONB;
