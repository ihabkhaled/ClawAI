-- Additive: marks a speech-to-text call that never answered, whose cost is a bounded estimate.
-- Existing rows are measurements, so the default is false.
ALTER TABLE "transcription_platform_costs" ADD COLUMN "estimated" BOOLEAN NOT NULL DEFAULT false;
