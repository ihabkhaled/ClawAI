-- Ollama Cloud retires models (2027-01-07 and earlier). Stored chat picks move to the successor.
-- Message history and last_model are left as they were. updated_at is not touched, so the chat list keeps its order.
-- Idempotent: a second run finds no old name. The same table is in model-retirement.constants.ts.

BEGIN;

CREATE TEMPORARY TABLE retired_model (old TEXT PRIMARY KEY, successor TEXT NOT NULL) ON COMMIT DROP;
INSERT INTO retired_model (old, successor) VALUES
  ('glm-5.2', 'glm-5.4'),
  ('kimi-k2.7-code', 'glm-5.4'),
  ('kimi-k2.6', 'glm-5.4'),
  ('muse-spark-open', 'glm-5.4'),
  ('deepseek-v4-pro', 'deepseek-v4.1-flash'),
  ('deepseek-v4-pro:0813', 'deepseek-v4.1-flash'),
  ('deepseek-v4-pro:preview', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash:0731', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash:preview', 'deepseek-v4.1-flash'),
  ('qwen3.5:397b', 'glm-5.3'),
  ('glm-5.1', 'glm-5.4'),
  ('minimax-m2.7', 'minimax-m3'),
  ('mistral-large-3:675b', 'mistral-large-4'),
  ('nemotron-3-nano:30b', 'nemotron-3.5-super'),
  ('glm-5.2:cloud', 'glm-5.4'),
  ('kimi-k2.7-code:cloud', 'glm-5.4'),
  ('kimi-k2.6:cloud', 'glm-5.4'),
  ('muse-spark-open:cloud', 'glm-5.4'),
  ('deepseek-v4-pro:cloud', 'deepseek-v4.1-flash'),
  ('deepseek-v4-flash:cloud', 'deepseek-v4.1-flash'),
  ('glm-5.1:cloud', 'glm-5.4'),
  ('minimax-m2.7:cloud', 'minimax-m3');

UPDATE chat_threads AS t SET preferred_model = r.successor
FROM retired_model AS r
WHERE t.preferred_provider IN ('OLLAMA', 'OLLAMA_CLOUD') AND t.preferred_model = r.old;

UPDATE chat_threads AS t SET judge_model = split_part(t.judge_model, ':', 1) || ':' || r.successor
FROM retired_model AS r
WHERE t.judge_model IN ('OLLAMA:' || r.old, 'OLLAMA_CLOUD:' || r.old);

UPDATE chat_threads AS t SET critic_model = split_part(t.critic_model, ':', 1) || ':' || r.successor
FROM retired_model AS r
WHERE t.critic_model IN ('OLLAMA:' || r.old, 'OLLAMA_CLOUD:' || r.old);

COMMIT;
