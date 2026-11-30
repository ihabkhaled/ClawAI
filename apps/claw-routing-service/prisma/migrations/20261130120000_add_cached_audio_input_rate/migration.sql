-- Google lists cached AUDIO apart from other cached input (2.5 Flash-Lite $0.03 against $0.01 per
-- million). NULL keeps the cached input rate, so every existing row prices exactly as before. No
-- price is written here.
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "cached_audio_input_per_million_micro_usd" BIGINT;
