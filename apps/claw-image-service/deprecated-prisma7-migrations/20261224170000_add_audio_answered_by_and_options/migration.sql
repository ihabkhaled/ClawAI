-- Additive and idempotent: safe to re-run. Old rows keep NULL / false.
-- Who really answered (a row made with AUDIO_AUTO keeps its provider so a retry walks the list again),
-- and the speech and music options a retry must repeat.

ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "answered_provider" TEXT;
ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "answered_model" TEXT;
ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "answered_voice" TEXT;
ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "language" TEXT;
ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "speed" DOUBLE PRECISION;
ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "style" TEXT;
ALTER TABLE "audio_generations" ADD COLUMN IF NOT EXISTS "instrumental" BOOLEAN NOT NULL DEFAULT false;
