-- OpenRouter publishes audio input, cached audio input, image output and long-prompt prices. All
-- seven columns are NULL until the next model sync writes them; nothing else changes.
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "audio_input_usd_per_million" DECIMAL(12,6);
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "cached_audio_input_usd_per_million" DECIMAL(12,6);
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "image_output_usd_per_million" DECIMAL(12,6);
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "long_context_threshold_tokens" INTEGER;
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "long_context_input_usd_per_million" DECIMAL(12,6);
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "long_context_cached_input_usd_per_million" DECIMAL(12,6);
ALTER TABLE "connector_models" ADD COLUMN IF NOT EXISTS "long_context_output_usd_per_million" DECIMAL(12,6);
