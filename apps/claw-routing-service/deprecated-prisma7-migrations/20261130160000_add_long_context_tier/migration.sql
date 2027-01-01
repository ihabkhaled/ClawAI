-- Some providers bill a dearer rate above a prompt size (Google Gemini Pro above 200,000 input
-- tokens, OpenAI GPT-5.4 and later above 272,000, xAI above 200,000). All four columns are NULL on
-- every existing row, so every existing row prices exactly as before. No price is written here.
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "long_context_threshold_tokens" BIGINT;
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "long_context_input_per_million_micro_usd" BIGINT;
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "long_context_cached_input_per_million_micro_usd" BIGINT;
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "long_context_output_per_million_micro_usd" BIGINT;
