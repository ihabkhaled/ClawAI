-- Chat sends the lowest listed value when nobody picked a level (ADR-358), so a model that can switch thinking off
-- must list `none` before that rule runs. Same values as constants/model-effort.constants.ts; a sync writes them too.
-- Gemini keys are stored as `models/<id>`.
UPDATE "connector_models" SET "effort_values" = ARRAY['none', 'low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'OPENAI' AND "model_key" = 'gpt-5.1';
UPDATE "connector_models" SET "effort_values" = ARRAY['none', 'low', 'medium', 'high', 'xhigh']::TEXT[]
  WHERE "provider" = 'OPENAI' AND "model_key" IN ('gpt-5.2', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.5');
UPDATE "connector_models" SET "effort_values" = ARRAY['none', 'low', 'medium', 'high', 'xhigh', 'max']::TEXT[]
  WHERE "provider" = 'OPENAI' AND "model_key" IN ('gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-6-sol', 'gpt-6-luna');
UPDATE "connector_models" SET "effort_values" = ARRAY['none', 'low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'GEMINI' AND regexp_replace("model_key", '^models/', '') IN ('gemini-2.5-flash', 'gemini-2.5-flash-lite');
UPDATE "connector_models" SET "effort_values" = ARRAY['minimal', 'low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'GEMINI' AND regexp_replace("model_key", '^models/', '') IN ('gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.6-flash');
UPDATE "connector_models" SET "effort_values" = ARRAY['low', 'medium', 'high']::TEXT[]
  WHERE "provider" = 'GEMINI' AND regexp_replace("model_key", '^models/', '') IN ('gemini-2.5-pro', 'gemini-3.1-pro-preview', 'gemini-3.8-flash', 'gemini-4-argon');
UPDATE "connector_models" SET "effort_values" = ARRAY['none', 'low', 'medium']::TEXT[]
  WHERE "provider" = 'GROK' AND "model_key" = 'grok-4.3';

-- OpenRouter does not list `none`, and the stored rows do not say which models must reason. Adding it everywhere is
-- safe: a model that refuses it is asked again without it, and the next sync removes it from those.
UPDATE "connector_models" SET "effort_values" = array_prepend('none', "effort_values")
  WHERE "provider" = 'OPENROUTER' AND cardinality("effort_values") > 0 AND NOT ('none' = ANY("effort_values"));
