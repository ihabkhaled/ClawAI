-- Reasoning-effort values each model accepts (empty = none known, nothing is sent).
ALTER TABLE "connector_models" ADD COLUMN "effort_values" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Seed rows that already exist from the documented table, so they do not wait for the next sync.
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'OPENAI' AND "model_key" IN ('gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-5.1', 'o1', 'o3', 'o3-mini', 'o4-mini');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium', 'high', 'xhigh']::TEXT[]
  WHERE "provider" = 'OPENAI' AND "model_key" IN ('gpt-5.2', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.5', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6-sol', 'gpt-6-luna');
UPDATE "connector_models" SET "effort_values" = ARRAY['medium', 'high', 'xhigh']::TEXT[]
  WHERE "provider" = 'OPENAI' AND "model_key" IN ('gpt-5.4-pro', 'gpt-5.5-pro');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'GEMINI' AND "model_key" IN ('gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-argon');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium', 'high', 'xhigh']::TEXT[]
  WHERE "provider" = 'GROK' AND "model_key" IN ('grok-4.7', 'grok-4.6');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'GROK' AND "model_key" IN ('grok-4.5');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium']::TEXT[]
  WHERE "provider" = 'GROK' AND "model_key" IN ('grok-4.3');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'high']::TEXT[]
  WHERE "provider" = 'GROK' AND "model_key" IN ('grok-3-mini');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'high', 'max']::TEXT[]
  WHERE "provider" = 'DEEPSEEK' AND "model_key" IN ('deepseek-v4-pro', 'deepseek-v4-flash', 'deepseek-v4.1-pro', 'deepseek-v4.1-flash');
