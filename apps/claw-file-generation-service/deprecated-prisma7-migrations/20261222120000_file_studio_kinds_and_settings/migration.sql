-- File studio: a failure keeps its numbers, a retry its render options, and file-generation-service hosts the settings
-- registry for its own keys (rule 76, ADR-295, ADR-300). The formats and kinds came one release earlier, in
-- 20261222110000_file_studio_formats_and_kinds. Additive and safe to re-run.
ALTER TABLE "file_generations"
  ADD COLUMN IF NOT EXISTS "render_options" JSONB,
  ADD COLUMN IF NOT EXISTS "error_params" JSONB,
  ADD COLUMN IF NOT EXISTS "loss_notes" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "result_info" JSONB;

-- No setting row is inserted here: the boot seeder adds defaults with ON CONFLICT DO NOTHING, so a deploy never
-- overwrites a value an admin set. The actor columns are opaque auth-service user ids with no foreign key.
CREATE TABLE IF NOT EXISTS "tunable_settings" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "value" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "default_hash" VARCHAR(64),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" TEXT,

    CONSTRAINT "tunable_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "tunable_setting_history" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "action" VARCHAR(16) NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "version" INTEGER NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "actor_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tunable_setting_history_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "tunable_settings_key_key" ON "tunable_settings"("key");
CREATE INDEX IF NOT EXISTS "tunable_setting_history_key_created_at_idx" ON "tunable_setting_history"("key", "created_at");
CREATE INDEX IF NOT EXISTS "tunable_setting_history_actor_user_id_idx" ON "tunable_setting_history"("actor_user_id");

-- After a rollback: scripts/rollback/20261222120000_file_studio_kinds_and_settings.sql put aside what the older image
-- could not read. Those files get their format, name and content back; what the older image did meanwhile (status,
-- expired bytes) stays. On any other run there is nothing here.
DO $$ BEGIN
  IF to_regclass('"rolled_back_file_generations"') IS NOT NULL THEN
    UPDATE "file_generations" AS g
    SET "format" = aside."format"::"FileFormat", "filename" = aside."filename", "content" = aside."content"
    FROM "rolled_back_file_generations" AS aside
    WHERE g."id" = aside."generation_id";
    DROP TABLE "rolled_back_file_generations";
  END IF;
END $$;
