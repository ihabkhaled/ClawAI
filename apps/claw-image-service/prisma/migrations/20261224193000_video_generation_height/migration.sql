-- Idempotent: safe to re-run. Only an addition: the short side, in pixels, a clip is filmed at.
-- Null on every old row and on a row nobody asked a size for (the admin default height applies then).
ALTER TABLE "video_generations" ADD COLUMN IF NOT EXISTS "height_pixels" INTEGER;
