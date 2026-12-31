-- Pauses TRANSCRIBE measures in each speech-to-text chunk, so clips are cut between sentences.
-- Nullable and additive: rows stored before this keep NULL. The worker's table grant already covers it.
ALTER TABLE "highlight_transcript_segments" ADD COLUMN "pauses" JSONB;
