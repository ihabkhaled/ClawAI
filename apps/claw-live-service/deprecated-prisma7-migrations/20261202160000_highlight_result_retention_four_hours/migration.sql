-- Highlight Studio results are kept for 4 hours, not 2 (owner decision 2026-12-02, ADR-249 amendment).
--
-- A policy version is never edited, so this publishes a NEW active version: a copy of the active one with
-- `resultRetentionHours` raised to 4, the way an admin save does it (same advisory lock, version max + 1,
-- the active key moved, created_by NULL). Nothing else in the config changes. A job pins the version it
-- started under, so a job that already finished keeps its own deadline; only jobs that finish later get 4
-- hours. The value is only RAISED: a version that already holds 4 or more (an administrator's own choice)
-- is left alone, so a second run, or an install an administrator already set to 4, does nothing.
-- An absent key (the code default, now 4 too) is left to the default. An empty table is left to the seeder.
DO $$
DECLARE
  previous_id TEXT;
  previous_version INTEGER;
  previous_config JSONB;
  next_version INTEGER;
  current_value JSONB;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('highlight:policy', 0));

  SELECT "id", "version", "config" INTO previous_id, previous_version, previous_config
    FROM "highlight_policy_versions"
   WHERE "active_key" = 'active'
     FOR UPDATE;

  IF previous_id IS NULL THEN
    RETURN;
  END IF;

  current_value := previous_config -> 'resultRetentionHours';
  IF jsonb_typeof(current_value) IS DISTINCT FROM 'number' OR current_value::text::numeric >= 4 THEN
    RETURN;
  END IF;

  SELECT MAX("version") + 1 INTO next_version FROM "highlight_policy_versions";

  UPDATE "highlight_policy_versions" SET "active_key" = NULL WHERE "id" = previous_id;

  INSERT INTO "highlight_policy_versions" ("id", "version", "active_key", "config", "note")
  VALUES (
    gen_random_uuid()::text,
    next_version,
    'active',
    jsonb_set(previous_config, ARRAY['resultRetentionHours'], '4'::jsonb),
    'result retention 4 hours 2026-12-02 (owner decision, ADR-249 amendment): copy of version '
      || previous_version::text || ' with resultRetentionHours 4'
  );
END
$$;
