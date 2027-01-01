-- The money cap of each option a job was started with. Additive: an older image never reads it.
ALTER TABLE "research_jobs" ADD COLUMN "optionCaps" JSONB;
