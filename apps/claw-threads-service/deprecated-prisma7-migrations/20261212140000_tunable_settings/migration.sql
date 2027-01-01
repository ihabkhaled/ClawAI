-- Rule 76 / ADR-295 / ADR-300: threads-service hosts the admin-tunable settings registry for its own keys (shared module @claw/shared-settings-nest, ADR-300).
-- Additive and idempotent: every statement tolerates a re-run, nothing existing is touched. No row is seeded here;
-- the boot seeder inserts defaults with ON CONFLICT DO NOTHING so a deploy never overwrites a value an admin set.
-- The actor columns are opaque auth-service user ids with no foreign key (this database never joins to auth's).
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
