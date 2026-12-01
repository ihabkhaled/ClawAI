-- Highlight Studio: results can be downloaded for 2 hours after a job finishes, then they are wiped
-- for good (owner decision 2026-12-01, ADR-249). Additive: one nullable column and one index, and no
-- job row is rewritten. A job that finished before this keeps the `clips_expire_at` it was given.

-- AlterTable
ALTER TABLE "highlight_jobs" ADD COLUMN "results_wiped_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "highlight_jobs_results_wiped_at_clips_expire_at_idx" ON "highlight_jobs"("results_wiped_at", "clips_expire_at");

-- The policy. A version is never edited, so this publishes a NEW active version: a copy of the
-- active one with resultRetentionHours 2, the same way an admin save does it (same advisory lock,
-- version max + 1, the active key moved). It runs once and only while the active version carries no
-- value of its own: a value an administrator typed stays. An empty table is left to the seeder (the
-- server's default is 2). Older versions stay valid, so an administrator can roll back to one.
-- NOTE for a rollback of the service image: an older live-service refuses the new key (its policy
-- schema is strict), so roll the policy back to the previous version too.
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

  IF previous_id IS NULL OR previous_config ? 'resultRetentionHours' THEN
    RETURN;
  END IF;

  SELECT MAX("version") + 1 INTO next_version FROM "highlight_policy_versions";

  UPDATE "highlight_policy_versions" SET "active_key" = NULL WHERE "id" = previous_id;

  INSERT INTO "highlight_policy_versions" ("id", "version", "active_key", "config", "note")
  VALUES (
    gen_random_uuid()::text,
    next_version,
    'active',
    jsonb_set(previous_config, '{resultRetentionHours}', '2'::jsonb, true),
    'migration (owner decision 2026-12-01): results are downloadable for 2 hours, then wiped; copy of version '
      || previous_version::text || ' with resultRetentionHours 2'
  );
END
$$;
