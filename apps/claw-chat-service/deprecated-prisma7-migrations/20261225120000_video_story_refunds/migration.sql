-- chat-service: refunds of video stories lost through our fault, kept until auth-service books them.
-- Additive and idempotent: one new type and table, nothing existing is touched. Ids and counts only.
DO $$ BEGIN
    CREATE TYPE "VideoStoryRefundState" AS ENUM ('OPEN', 'PENDING', 'DONE', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "video_story_refunds" (
    "id" VARCHAR(128) NOT NULL,
    "user_id" VARCHAR(64) NOT NULL,
    "request_ids" TEXT[],
    "state" "VideoStoryRefundState" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_story_refunds_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "video_story_refunds_state_created_at_idx" ON "video_story_refunds"("state", "created_at");
CREATE INDEX IF NOT EXISTS "video_story_refunds_user_id_created_at_idx" ON "video_story_refunds"("user_id", "created_at");
