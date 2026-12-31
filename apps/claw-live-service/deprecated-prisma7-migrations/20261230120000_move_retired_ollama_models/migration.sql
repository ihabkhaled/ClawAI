-- Highlight and Live keep their platform model chains in a versioned policy. When the ACTIVE version names a
-- retired Ollama model, a NEW version with the successors is published; older versions stay as they were.
-- Only chain entries whose connector is the hosted Ollama one are renamed: DeepSeek's own connector sells
-- models with the same names (deepseek-v4-pro, deepseek-v4-flash), and those are not retired.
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

-- Renames `model` in every object whose `connector` is hosted Ollama, at any depth.
CREATE FUNCTION pg_temp.move_retired(doc jsonb) RETURNS jsonb LANGUAGE plpgsql AS $fn$
DECLARE
  result jsonb;
  successor_name text;
BEGIN
  IF jsonb_typeof(doc) = 'array' THEN
    SELECT coalesce(jsonb_agg(pg_temp.move_retired(e.item) ORDER BY e.position), '[]'::jsonb)
      INTO result FROM jsonb_array_elements(doc) WITH ORDINALITY AS e(item, position);
    RETURN result;
  END IF;
  IF jsonb_typeof(doc) <> 'object' THEN
    RETURN doc;
  END IF;
  SELECT coalesce(jsonb_object_agg(e.key, pg_temp.move_retired(e.value)), '{}'::jsonb)
    INTO result FROM jsonb_each(doc) AS e;
  IF upper(doc ->> 'connector') IN ('OLLAMA', 'OLLAMA_CLOUD') THEN
    SELECT r.successor INTO successor_name FROM retired_model AS r WHERE r.old = doc ->> 'model';
    IF successor_name IS NOT NULL THEN
      result := jsonb_set(result, '{model}', to_jsonb(successor_name));
    END IF;
  END IF;
  RETURN result;
END
$fn$;

DO $$
DECLARE
  active highlight_policy_versions%ROWTYPE;
  moved jsonb;
BEGIN
  SELECT * INTO active FROM highlight_policy_versions WHERE active_key IS NOT NULL ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  moved := pg_temp.move_retired(active.config::jsonb);
  IF moved = active.config::jsonb THEN
    RETURN;
  END IF;
  UPDATE highlight_policy_versions SET active_key = NULL WHERE id = active.id;
  INSERT INTO highlight_policy_versions (id, version, active_key, config, note, created_by, created_at)
  VALUES (
    gen_random_uuid()::text,
    (SELECT max(version) + 1 FROM highlight_policy_versions),
    active.active_key,
    moved,
    'Retired Ollama models moved to their successors (2026-12-30)',
    active.created_by,
    CURRENT_TIMESTAMP
  );
END $$;

DO $$
DECLARE
  active live_policy_versions%ROWTYPE;
  moved jsonb;
BEGIN
  SELECT * INTO active FROM live_policy_versions WHERE active_key IS NOT NULL ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  moved := pg_temp.move_retired(active.config::jsonb);
  IF moved = active.config::jsonb THEN
    RETURN;
  END IF;
  UPDATE live_policy_versions SET active_key = NULL WHERE id = active.id;
  INSERT INTO live_policy_versions (id, version, active_key, config, note, created_by, created_at)
  VALUES (
    gen_random_uuid()::text,
    (SELECT max(version) + 1 FROM live_policy_versions),
    active.active_key,
    moved,
    'Retired Ollama models moved to their successors (2026-12-30)',
    active.created_by,
    CURRENT_TIMESTAMP
  );
END $$;

COMMIT;
