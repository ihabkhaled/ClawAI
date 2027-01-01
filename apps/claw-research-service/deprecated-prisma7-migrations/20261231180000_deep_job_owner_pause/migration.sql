-- An owner pausing their own job: the wish while a worker holds it, and how often it was paused. Additive, with
-- defaults, so the release before this one runs unchanged on the new columns.
ALTER TABLE "research_jobs" ADD COLUMN "ownerPauseRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "research_jobs" ADD COLUMN "ownerPauses" INTEGER NOT NULL DEFAULT 0;
