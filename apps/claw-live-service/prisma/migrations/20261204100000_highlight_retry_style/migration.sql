-- ADR-270: the user's wording request for a job.
ALTER TABLE "highlight_jobs" ADD COLUMN "style_instructions" TEXT;

-- Automatic uploads now follow the job's visibility. Jobs created before this release were promised
-- a private upload, so their stored choice becomes private.
UPDATE "highlight_jobs" SET "visibility" = 'PRIVATE' WHERE "auto_upload" = true AND "visibility" <> 'PRIVATE';
