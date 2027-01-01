-- Idempotent: safe to re-run against a database that already has any of these objects.

DO $$ BEGIN
  CREATE TYPE "VideoProjectStatus" AS ENUM ('DRAFT', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'STOPPED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "VideoProjectStep" AS ENUM ('STORYBOARD', 'SHOTS', 'VOICE', 'MUSIC', 'ASSEMBLE', 'CHECK', 'DELIVER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "VideoProjectKind" AS ENUM ('FILMED', 'DRAWN', 'MIXED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "VideoShotKind" AS ENUM ('FILMED', 'DRAWN', 'PICTURE', 'VOICE', 'MUSIC');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "VideoShotStatus" AS ENUM ('PENDING', 'HELD', 'RUNNING', 'STORED', 'SETTLED', 'FAILED', 'SKIPPED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "video_projects" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "thread_id" TEXT,
    "message_id" TEXT,
    "assistant_message_id" TEXT,
    "idempotency_key" TEXT,
    "status" "VideoProjectStatus" NOT NULL DEFAULT 'DRAFT',
    "step" "VideoProjectStep" NOT NULL DEFAULT 'STORYBOARD',
    "kind" "VideoProjectKind" NOT NULL DEFAULT 'DRAWN',
    "spec" JSONB NOT NULL,
    "shape" TEXT NOT NULL,
    "height" INTEGER NOT NULL,
    "fps" INTEGER NOT NULL,
    "target_seconds" INTEGER NOT NULL,
    "language" TEXT,
    "quoted_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "charged_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "refunded_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "platform_cost_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "refund_reason" TEXT,
    "quote_expires_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMP(3),
    "resume_count" INTEGER NOT NULL DEFAULT 0,
    "assemble_attempts" INTEGER NOT NULL DEFAULT 0,
    "stop_requested_at" TIMESTAMP(3),
    "error_code" TEXT,
    "error_message" TEXT,
    "output_file_id" TEXT,
    "output_ms" INTEGER,
    "shots_keep_until" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_projects_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "video_shots" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "scene_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "VideoShotKind" NOT NULL,
    "status" "VideoShotStatus" NOT NULL DEFAULT 'PENDING',
    "provider" TEXT,
    "model" TEXT,
    "price_key" TEXT,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "height" INTEGER,
    "prompt" TEXT,
    "reference_file_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hold_reservation_id" TEXT,
    "hold_expires_at" TIMESTAMP(3),
    "vendor_called_at" TIMESTAMP(3),
    "provider_operation_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "remakes" INTEGER NOT NULL DEFAULT 0,
    "quoted_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "charged_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "vendor_cost_micro_usd" INTEGER NOT NULL DEFAULT 0,
    "output_file_id" TEXT,
    "output_bytes" INTEGER,
    "output_ms" INTEGER,
    "keep_until" TIMESTAMP(3),
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_shots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "video_projects_user_id_idempotency_key_key" ON "video_projects"("user_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "video_projects_user_id_created_at_idx" ON "video_projects"("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "video_projects_status_lease_expires_at_idx" ON "video_projects"("status", "lease_expires_at");
CREATE INDEX IF NOT EXISTS "video_projects_shots_keep_until_idx" ON "video_projects"("shots_keep_until");
CREATE INDEX IF NOT EXISTS "video_projects_assistant_message_id_idx" ON "video_projects"("assistant_message_id");

CREATE UNIQUE INDEX IF NOT EXISTS "video_shots_project_id_scene_id_kind_key" ON "video_shots"("project_id", "scene_id", "kind");
CREATE INDEX IF NOT EXISTS "video_shots_project_id_position_idx" ON "video_shots"("project_id", "position");
CREATE INDEX IF NOT EXISTS "video_shots_user_id_idx" ON "video_shots"("user_id");
CREATE INDEX IF NOT EXISTS "video_shots_keep_until_idx" ON "video_shots"("keep_until");
CREATE INDEX IF NOT EXISTS "video_shots_status_hold_expires_at_idx" ON "video_shots"("status", "hold_expires_at");

DO $$ BEGIN
  ALTER TABLE "video_shots" ADD CONSTRAINT "video_shots_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "video_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
