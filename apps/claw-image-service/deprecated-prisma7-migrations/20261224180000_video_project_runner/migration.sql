-- Idempotent: safe to re-run. Only additions: the payer, the end card flag and the ladder step of a shot.

ALTER TABLE "video_projects" ADD COLUMN IF NOT EXISTS "title" TEXT;
ALTER TABLE "video_projects" ADD COLUMN IF NOT EXISTS "payer" TEXT;
ALTER TABLE "video_projects" ADD COLUMN IF NOT EXISTS "vendor_cost_micro_usd" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "video_projects" ADD COLUMN IF NOT EXISTS "end_card" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "video_projects" ADD COLUMN IF NOT EXISTS "captions" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "video_projects" ADD COLUMN IF NOT EXISTS "retry_of_id" TEXT;

ALTER TABLE "video_shots" ADD COLUMN IF NOT EXISTS "rung" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "video_projects_user_id_status_idx" ON "video_projects"("user_id", "status");
