-- Some Gemini models charge more for audio input than for text (2.5 Flash-Lite $0.30 vs $0.10 per
-- million). NULL keeps the plain input rate, so every existing row prices exactly as before.
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "audio_input_per_million_micro_usd" BIGINT;
