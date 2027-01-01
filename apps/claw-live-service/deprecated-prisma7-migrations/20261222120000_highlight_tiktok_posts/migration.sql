-- TikTok posting with spaced scheduling (ADR-314). Additive: one enum and four new tables; no
-- existing table changes. An older build ignores them.
-- CreateEnum
CREATE TYPE "highlight_tiktok_post_status" AS ENUM ('QUEUED', 'POSTING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'CANCELLED', 'OUTCOME_UNKNOWN');

-- CreateTable
CREATE TABLE "highlight_tiktok_app_config" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "client_key" TEXT,
    "client_secret_cipher" TEXT,
    "redirect_uri" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "audited" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "highlight_tiktok_app_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_tiktok_accounts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "open_id" TEXT NOT NULL,
    "nickname" TEXT NOT NULL,
    "refresh_token_cipher" TEXT NOT NULL,
    "status" "HighlightYoutubeAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "refresh_lease_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "highlight_tiktok_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_tiktok_posts" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "clip_id" TEXT NOT NULL,
    "rendition_id" TEXT NOT NULL,
    "asset_id" TEXT NOT NULL,
    "aspect" "HighlightRenditionAspect" NOT NULL,
    "account_id" TEXT,
    "user_id" TEXT NOT NULL,
    "open_id" TEXT NOT NULL,
    "status" "highlight_tiktok_post_status" NOT NULL DEFAULT 'QUEUED',
    "active_key" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "privacy_level" TEXT NOT NULL,
    "allow_comment" BOOLEAN NOT NULL,
    "allow_duet" BOOLEAN NOT NULL,
    "allow_stitch" BOOLEAN NOT NULL,
    "your_brand" BOOLEAN NOT NULL,
    "branded_content" BOOLEAN NOT NULL,
    "consent_version" TEXT NOT NULL,
    "consented_at" TIMESTAMP(3) NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "publish_at" TIMESTAMP(3) NOT NULL,
    "hold_until" TIMESTAMP(3) NOT NULL,
    "held_bytes" BIGINT NOT NULL,
    "held_at" TIMESTAMP(3),
    "released_at" TIMESTAMP(3),
    "init_started_at" TIMESTAMP(3),
    "publish_id" TEXT,
    "post_id" TEXT,
    "pull_expires_at" TIMESTAMP(3),
    "error_code" TEXT,
    "fail_reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3),
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMP(3),
    "generation" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "highlight_tiktok_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_tiktok_sends" (
    "id" TEXT NOT NULL,
    "open_key" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL,

CONSTRAINT "highlight_tiktok_sends_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "highlight_tiktok_sends_open_key_sent_at_idx" ON "highlight_tiktok_sends"("open_key", "sent_at");

-- CreateIndex
CREATE INDEX "highlight_tiktok_sends_sent_at_idx" ON "highlight_tiktok_sends"("sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_tiktok_accounts_open_id_key" ON "highlight_tiktok_accounts"("open_id");

-- CreateIndex
CREATE INDEX "highlight_tiktok_accounts_user_id_idx" ON "highlight_tiktok_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_tiktok_posts_active_key_key" ON "highlight_tiktok_posts"("active_key");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_status_publish_at_idx" ON "highlight_tiktok_posts"("status", "publish_at");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_open_id_status_idx" ON "highlight_tiktok_posts"("open_id", "status");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_user_id_created_at_idx" ON "highlight_tiktok_posts"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_job_id_idx" ON "highlight_tiktok_posts"("job_id");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_clip_id_idx" ON "highlight_tiktok_posts"("clip_id");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_account_id_idx" ON "highlight_tiktok_posts"("account_id");

-- CreateIndex
CREATE INDEX "highlight_tiktok_posts_released_at_status_idx" ON "highlight_tiktok_posts"("released_at", "status");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_tiktok_posts_user_id_idempotency_key_rendition_id_key" ON "highlight_tiktok_posts"("user_id", "idempotency_key", "rendition_id");

-- AddForeignKey
ALTER TABLE "highlight_tiktok_posts" ADD CONSTRAINT "highlight_tiktok_posts_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_tiktok_posts" ADD CONSTRAINT "highlight_tiktok_posts_clip_id_fkey" FOREIGN KEY ("clip_id") REFERENCES "highlight_clips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_tiktok_posts" ADD CONSTRAINT "highlight_tiktok_posts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "highlight_tiktok_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
