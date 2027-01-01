-- ADR-260: auto-upload can now be chosen at creation for a YouTube link. When the job finishes the API proves
-- the video is on the user's connected channel; when it is not, nothing is uploaded and the error code that
-- says why (HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED) is kept here so the job page can show an existing message.
-- Additive and safe on production data: nullable, no default, no backfill. Only the API writes it, so the
-- worker role needs no grant.
ALTER TABLE "highlight_jobs" ADD COLUMN "auto_upload_note" TEXT;
