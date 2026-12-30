-- Highlight and Live keep their platform model chains in a versioned policy. When the ACTIVE version names a
-- retired Ollama model, a NEW version with the successors is published; older versions stay as they were.
-- Idempotent: the new active version names no old model, so a second run does nothing.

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

DO $$
DECLARE
  active highlight_policy_versions%ROWTYPE;
  moved TEXT;
  item RECORD;
BEGIN
  SELECT * INTO active FROM highlight_policy_versions WHERE active_key IS NOT NULL ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  moved := active.config::text;
  FOR item IN SELECT old, successor FROM retired_model LOOP
    moved := replace(moved, '"model": "' || item.old || '"', '"model": "' || item.successor || '"');
  END LOOP;
  IF moved = active.config::text THEN
    RETURN;
  END IF;
  UPDATE highlight_policy_versions SET active_key = NULL WHERE id = active.id;
  INSERT INTO highlight_policy_versions (id, version, active_key, config, note, created_by, created_at)
  VALUES (
    gen_random_uuid()::text,
    (SELECT max(version) + 1 FROM highlight_policy_versions),
    active.active_key,
    moved::jsonb,
    'Retired Ollama models moved to their successors (2026-12-30)',
    active.created_by,
    CURRENT_TIMESTAMP
  );
END $$;

DO $$
DECLARE
  active live_policy_versions%ROWTYPE;
  moved TEXT;
  item RECORD;
BEGIN
  SELECT * INTO active FROM live_policy_versions WHERE active_key IS NOT NULL ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  moved := active.config::text;
  FOR item IN SELECT old, successor FROM retired_model LOOP
    moved := replace(moved, '"model": "' || item.old || '"', '"model": "' || item.successor || '"');
  END LOOP;
  IF moved = active.config::text THEN
    RETURN;
  END IF;
  UPDATE live_policy_versions SET active_key = NULL WHERE id = active.id;
  INSERT INTO live_policy_versions (id, version, active_key, config, note, created_by, created_at)
  VALUES (
    gen_random_uuid()::text,
    (SELECT max(version) + 1 FROM live_policy_versions),
    active.active_key,
    moved::jsonb,
    'Retired Ollama models moved to their successors (2026-12-30)',
    active.created_by,
    CURRENT_TIMESTAMP
  );
END $$;

COMMIT;
