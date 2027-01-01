-- Highlight Studio: no picked model has to read images any more (owner decision 2026-12-01).
-- A policy version is never edited, so this publishes a NEW active version: a copy of the active one
-- with minVisionModels 0, the same way an admin save does it (same advisory lock, version max + 1,
-- the active key moved). It runs once and changes a stored value of 2 only, the seeded default: any
-- other number is an administrator's own choice and stays. An empty table is left to the seeder,
-- which now writes 0. Older versions stay valid, so an administrator can roll back to one.
DO $$
DECLARE
  previous_id TEXT;
  previous_version INTEGER;
  previous_config JSONB;
  next_version INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('highlight:policy', 0));

  SELECT "id", "version", "config" INTO previous_id, previous_version, previous_config
    FROM "highlight_policy_versions"
   WHERE "active_key" = 'active'
     FOR UPDATE;

  IF previous_id IS NULL OR (previous_config -> 'minVisionModels') IS DISTINCT FROM '2'::jsonb THEN
    RETURN;
  END IF;

  SELECT MAX("version") + 1 INTO next_version FROM "highlight_policy_versions";

  UPDATE "highlight_policy_versions" SET "active_key" = NULL WHERE "id" = previous_id;

  INSERT INTO "highlight_policy_versions" ("id", "version", "active_key", "config", "note")
  VALUES (
    gen_random_uuid()::text,
    next_version,
    'active',
    jsonb_set(previous_config, '{minVisionModels}', '0'::jsonb),
    'migration (owner decision 2026-12-01): picked models no longer have to see images; copy of version '
      || previous_version::text || ' with minVisionModels 0'
  );
END
$$;
