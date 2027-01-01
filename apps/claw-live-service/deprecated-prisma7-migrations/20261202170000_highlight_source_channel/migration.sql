-- ADR-258: clips of a YouTube video on the user's OWN connected channel may be uploaded.
-- The API proves ownership once through the official API (videos.list part=snippet) and stores the channel
-- id it found here; the uploader's pre-send checks then compare it with the account's channel id instead of
-- asking Google before every chunk. Additive and safe on production data: nullable, no default, no backfill
-- (a null is re-checked on the next upload). Only the API writes it, so the worker role needs no grant.
ALTER TABLE "highlight_jobs" ADD COLUMN "source_channel_id" TEXT;
