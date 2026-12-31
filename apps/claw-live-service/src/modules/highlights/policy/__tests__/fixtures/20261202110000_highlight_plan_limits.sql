-- Highlight Studio plan limits (owner decision 2026-12-02, ADR-256). Jobs a month: Free 10, Starter 20,
-- Plus 40, Pro 80, Team 150, Scale 300, trial 10. Longest video: Free 30 min, Starter 60, Plus 75, trial
-- 30 min; Pro, Team and Scale keep what they have (120, 240 and 240 min).
--
-- A policy version is never edited, so this publishes a NEW active version: a copy of the active one
-- with those two fields changed, the way an admin save does it (same advisory lock, version max + 1,
-- the active key moved, created_by NULL). Nothing else in the config changes, and the `admin` and
-- `unlimited` rows and every other key are not named here.
--
-- A number is only RAISED: a plan row that already holds the target or more (an administrator's own
-- choice) stays, and a null `jobsPerMonth` (no limit) stays null. A plan slug with no row is not added.
-- It publishes nothing when no field would change, so a second run, or an install the seeder already
-- gave these numbers, does nothing. An empty table is left to the seeder. Older versions stay valid,
-- so an administrator can roll back to one.
DO $$
DECLARE
  -- slug -> the two numbers; a missing field is left alone. Keep in step with the seeder
  -- (prisma/seeders/highlight-policy.seeder.cjs), which a spec compares with this table.
  targets CONSTANT JSONB := '{
    "free":    {"jobsPerMonth": 10,  "maxSourceSeconds": 1800},
    "starter": {"jobsPerMonth": 20,  "maxSourceSeconds": 3600},
    "plus":    {"jobsPerMonth": 40,  "maxSourceSeconds": 4500},
    "pro":     {"jobsPerMonth": 80},
    "team":    {"jobsPerMonth": 150},
    "scale":   {"jobsPerMonth": 300},
    "trial":   {"jobsPerMonth": 10,  "maxSourceSeconds": 1800}
  }'::jsonb;
  previous_id TEXT;
  previous_version INTEGER;
  previous_config JSONB;
  next_config JSONB;
  next_version INTEGER;
  plan_slug TEXT;
  plan_targets JSONB;
  field_name TEXT;
  field_target JSONB;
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

  next_config := previous_config;

  FOR plan_slug, plan_targets IN SELECT "key", "value" FROM jsonb_each(targets) LOOP
    IF jsonb_typeof(next_config -> 'plans' -> plan_slug) IS DISTINCT FROM 'object' THEN
      CONTINUE;
    END IF;
    FOR field_name, field_target IN SELECT "key", "value" FROM jsonb_each(plan_targets) LOOP
      current_value := next_config -> 'plans' -> plan_slug -> field_name;
      -- Raise only: a missing, null or non-number value is not ours to change.
      IF jsonb_typeof(current_value) = 'number' AND current_value::text::numeric < field_target::text::numeric THEN
        next_config := jsonb_set(next_config, ARRAY['plans', plan_slug, field_name], field_target);
      END IF;
    END LOOP;
  END LOOP;

  IF next_config IS NOT DISTINCT FROM previous_config THEN
    RETURN;
  END IF;

  SELECT MAX("version") + 1 INTO next_version FROM "highlight_policy_versions";

  UPDATE "highlight_policy_versions" SET "active_key" = NULL WHERE "id" = previous_id;

  INSERT INTO "highlight_policy_versions" ("id", "version", "active_key", "config", "note")
  VALUES (
    gen_random_uuid()::text,
    next_version,
    'active',
    next_config,
    'plan limits 2026-12-02 (owner decision, ADR-256): copy of version ' || previous_version::text
      || ' with new jobsPerMonth and maxSourceSeconds'
  );
END
$$;
