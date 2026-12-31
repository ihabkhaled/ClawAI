-- Highlight Studio (2026-11-29): long recorded videos to highlight clips. New highlight_* tables and
-- enum types only; no live_* table changes. Immutable rows (rights, charges, provider costs) and
-- tombstones carry plain ids so they outlive a deleted job.

-- CreateEnum
CREATE TYPE "HighlightJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'PAUSED_CREDITS', 'CANCELLING', 'CANCELLED', 'COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'DELETING');

-- CreateEnum
CREATE TYPE "HighlightStage" AS ENUM ('PREFLIGHT', 'ACQUIRE', 'SCAN', 'TRANSCRIBE', 'RESEARCH', 'OBSERVE', 'CANDIDATES', 'JUDGE', 'COPY', 'RENDER', 'FINALIZE');

-- CreateEnum
CREATE TYPE "HighlightStageStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'SKIPPED', 'DEGRADED', 'FAILED');

-- CreateEnum
CREATE TYPE "HighlightWorkUnitStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "HighlightPauseReason" AS ENUM ('CREDITS', 'APPROVED_CAP');

-- CreateEnum
CREATE TYPE "HighlightAspect" AS ENUM ('PORTRAIT', 'LANDSCAPE', 'BOTH');

-- CreateEnum
CREATE TYPE "HighlightRenditionAspect" AS ENUM ('PORTRAIT', 'LANDSCAPE');

-- CreateEnum
CREATE TYPE "HighlightVisibility" AS ENUM ('PRIVATE', 'UNLISTED', 'PUBLIC');

-- CreateEnum
CREATE TYPE "HighlightCategory" AS ENUM ('VIRAL_POTENTIAL', 'BEST_SCENE', 'HILARIOUS', 'FUNNY', 'COOL', 'EMOTIONAL', 'INFORMATIVE', 'SURPRISING', 'BEST_KILL', 'BEST_PLAY', 'CLUTCH', 'SWEATY', 'THUG_LIFE', 'FAIL', 'RAGE_REACTION', 'SCORING_PLAY', 'SKILL', 'DRAMA', 'CELEBRATION', 'KEY_DEVELOPMENT', 'DIRECT_QUOTE', 'EVIDENCE_SHOWN', 'CONFRONTATION', 'CONTEXT_EXPLAINED', 'REVEAL', 'LIVE_DEMO', 'VERDICT', 'PRACTICAL_TIP', 'COMPARISON', 'HOT_TAKE', 'STORY', 'DEBATE_CLASH', 'QUOTABLE', 'EXPERT_INSIGHT', 'PEAK_PERFORMANCE', 'CROWD_MOMENT');

-- CreateEnum
CREATE TYPE "HighlightAssetKind" AS ENUM ('SOURCE', 'AUDIO', 'FRAMES', 'CLIP_VIDEO', 'THUMBNAIL', 'CAPTIONS');

-- CreateEnum
CREATE TYPE "HighlightTranscriptSource" AS ENUM ('CAPTION_MANUAL', 'CAPTION_AUTO', 'STT');

-- CreateEnum
CREATE TYPE "HighlightTranscriptTiming" AS ENUM ('WORD', 'SENTENCE', 'CHUNK');

-- CreateEnum
CREATE TYPE "HighlightCandidateStatus" AS ENUM ('PROPOSED', 'SELECTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "HighlightClipStatus" AS ENUM ('PENDING', 'RENDERING', 'READY', 'FAILED', 'EXPIRED', 'DELETED');

-- CreateEnum
CREATE TYPE "HighlightRenditionStatus" AS ENUM ('PENDING', 'RENDERING', 'READY', 'FAILED', 'CANCELLED', 'EXPIRED', 'DELETED');

-- CreateEnum
CREATE TYPE "HighlightYoutubeAccountStatus" AS ENUM ('ACTIVE', 'REAUTH_REQUIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "HighlightPublicationStatus" AS ENUM ('QUEUED', 'WAITING_QUOTA', 'UPLOADING', 'PROCESSING', 'PUBLISHED', 'FAILED', 'OUTCOME_UNKNOWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HighlightChargeKind" AS ENUM ('ANALYSIS', 'MODEL', 'RENDER', 'CORRECTION');

-- CreateEnum
CREATE TYPE "HighlightRightsStage" AS ENUM ('CREATE', 'PUBLISH');

-- CreateTable
CREATE TABLE "highlight_jobs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "plan_slug" TEXT NOT NULL,
    "status" "HighlightJobStatus" NOT NULL DEFAULT 'QUEUED',
    "current_stage" "HighlightStage",
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "source_url" TEXT NOT NULL,
    "source_identity" TEXT NOT NULL,
    "platform" "LivePlatform" NOT NULL,
    "watch_url" TEXT NOT NULL,
    "title" TEXT,
    "duration_ms" INTEGER NOT NULL,
    "output_language" TEXT NOT NULL,
    "aspect" "HighlightAspect" NOT NULL,
    "clip_count" INTEGER NOT NULL,
    "clip_min_ms" INTEGER NOT NULL,
    "clip_max_ms" INTEGER NOT NULL,
    "categories" "HighlightCategory"[],
    "user_note" TEXT,
    "visibility" "HighlightVisibility" NOT NULL DEFAULT 'PRIVATE',
    "auto_upload" BOOLEAN NOT NULL DEFAULT false,
    "youtube_account_id" TEXT,
    "publish_defaults" JSONB NOT NULL DEFAULT '{}',
    "policy_version" INTEGER NOT NULL,
    "estimate_low_micro_usd" BIGINT NOT NULL,
    "estimate_high_micro_usd" BIGINT NOT NULL,
    "approved_max_micro_usd" BIGINT NOT NULL,
    "charged_micro_usd" BIGINT NOT NULL DEFAULT 0,
    "reserved_disk_bytes" BIGINT NOT NULL DEFAULT 0,
    "context_brief" JSONB,
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMP(3),
    "generation" INTEGER NOT NULL DEFAULT 0,
    "stale_claims" INTEGER NOT NULL DEFAULT 0,
    "resume_at" TIMESTAMP(3),
    "pause_reason" "HighlightPauseReason",
    "cancel_requested_at" TIMESTAMP(3),
    "delete_requested_at" TIMESTAMP(3),
    "failure_code" TEXT,
    "queued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "source_expires_at" TIMESTAMP(3),
    "clips_expire_at" TIMESTAMP(3),
    "finished_event_pending_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_job_models" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "supports_vision" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "highlight_job_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_stage_runs" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "stage" "HighlightStage" NOT NULL,
    "status" "HighlightStageStatus" NOT NULL DEFAULT 'PENDING',
    "units_total" INTEGER NOT NULL DEFAULT 0,
    "units_done" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_stage_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_work_units" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "stage" "HighlightStage" NOT NULL,
    "unit_key" TEXT NOT NULL,
    "status" "HighlightWorkUnitStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3),
    "input" JSONB NOT NULL DEFAULT '{}',
    "result" JSONB,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_work_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_assets" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "kind" "HighlightAssetKind" NOT NULL,
    "relative_path" TEXT NOT NULL,
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "sha256" TEXT NOT NULL,
    "producer_stage" "HighlightStage",
    "expires_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_transcript_segments" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "language" TEXT,
    "is_lyric" BOOLEAN NOT NULL DEFAULT false,
    "source" "HighlightTranscriptSource",
    "timing" "HighlightTranscriptTiming",
    "words" JSONB,

    CONSTRAINT "highlight_transcript_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_signal_buckets" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "bucket_index" INTEGER NOT NULL,
    "data" JSONB NOT NULL,

    CONSTRAINT "highlight_signal_buckets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_observations" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "unit_key" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "model_key" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "events" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_research_notes" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "url" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_research_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_candidates" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "candidate_key" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "category" "HighlightCategory" NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "local_score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "final_score" DOUBLE PRECISION,
    "rank" INTEGER,
    "status" "HighlightCandidateStatus" NOT NULL DEFAULT 'PROPOSED',
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_votes" (
    "id" TEXT NOT NULL,
    "candidate_id" TEXT NOT NULL,
    "model_position" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "category" "HighlightCategory",
    "comment" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_clips" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "candidate_id" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "category" "HighlightCategory" NOT NULL,
    "status" "HighlightClipStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "tags" TEXT NOT NULL DEFAULT '',
    "language" TEXT NOT NULL,
    "copy_version" INTEGER NOT NULL DEFAULT 1,
    "edited_by_user" BOOLEAN NOT NULL DEFAULT false,
    "explanation" JSONB,
    "captions" JSONB,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_clips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_renditions" (
    "id" TEXT NOT NULL,
    "clip_id" TEXT NOT NULL,
    "aspect" "HighlightRenditionAspect" NOT NULL,
    "render_version" INTEGER NOT NULL DEFAULT 1,
    "status" "HighlightRenditionStatus" NOT NULL DEFAULT 'PENDING',
    "video_asset_id" TEXT,
    "thumbnail_asset_id" TEXT,
    "captions_asset_id" TEXT,
    "size_bytes" BIGINT,
    "duration_ms" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "spec" JSONB,
    "error_code" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_renditions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_youtube_app_config" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "client_id" TEXT,
    "client_secret_cipher" TEXT,
    "redirect_uri" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_youtube_app_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_youtube_accounts" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "channel_title" TEXT NOT NULL,
    "refresh_token_cipher" TEXT NOT NULL,
    "scopes" TEXT[],
    "status" "HighlightYoutubeAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "consent_version" TEXT,
    "consented_at" TIMESTAMP(3),
    "last_verified_at" TIMESTAMP(3),
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "refresh_lease_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_youtube_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_oauth_states" (
    "id" TEXT NOT NULL,
    "state_hash" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "pkce_verifier_cipher" TEXT NOT NULL,
    "consent_version" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_publications" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "clip_id" TEXT NOT NULL,
    "rendition_id" TEXT NOT NULL,
    "account_id" TEXT,
    "user_id" TEXT NOT NULL,
    "status" "HighlightPublicationStatus" NOT NULL DEFAULT 'QUEUED',
    "active_key" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "tags" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "visibility" "HighlightVisibility" NOT NULL,
    "made_for_kids" BOOLEAN NOT NULL,
    "paid_promotion" BOOLEAN NOT NULL,
    "synthetic_media" BOOLEAN NOT NULL,
    "notify_subscribers" BOOLEAN NOT NULL DEFAULT false,
    "upload_session_cipher" TEXT,
    "bytes_sent" BIGINT NOT NULL DEFAULT 0,
    "total_bytes" BIGINT,
    "video_id" TEXT,
    "error_code" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3),
    "lease_owner" TEXT,
    "lease_expires_at" TIMESTAMP(3),
    "generation" INTEGER NOT NULL DEFAULT 0,
    "published_at" TIMESTAMP(3),
    "finished_event_pending_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_publications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_youtube_quota_days" (
    "day" TEXT NOT NULL,
    "insert_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_youtube_quota_days_pkey" PRIMARY KEY ("day")
);

-- CreateTable
CREATE TABLE "highlight_rights_attestations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "stage" "HighlightRightsStage" NOT NULL,
    "source_hash" TEXT NOT NULL,
    "locale" TEXT,
    "ip_hash" TEXT,
    "attested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_rights_attestations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_usage_charges" (
    "id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "kind" "HighlightChargeKind" NOT NULL,
    "units" INTEGER NOT NULL DEFAULT 0,
    "micro_usd" BIGINT NOT NULL DEFAULT 0,
    "reservation_id" TEXT,
    "policy_version" INTEGER NOT NULL,
    "corrects_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_usage_charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_provider_costs" (
    "id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "job_id" TEXT,
    "stage" "HighlightStage",
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "units" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cost_micro_usd" BIGINT,
    "latency_ms" INTEGER,
    "succeeded" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_provider_costs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_policy_versions" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "active_key" TEXT,
    "config" JSONB NOT NULL,
    "note" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_tombstones" (
    "job_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "job_created_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_tombstones_pkey" PRIMARY KEY ("job_id")
);

-- CreateIndex
CREATE INDEX "highlight_jobs_user_id_created_at_id_idx" ON "highlight_jobs"("user_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "highlight_jobs_status_resume_at_lease_expires_at_idx" ON "highlight_jobs"("status", "resume_at", "lease_expires_at");

-- CreateIndex
CREATE INDEX "highlight_jobs_finished_event_pending_at_idx" ON "highlight_jobs"("finished_event_pending_at");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_jobs_user_id_idempotency_key_key" ON "highlight_jobs"("user_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_job_models_job_id_provider_model_key" ON "highlight_job_models"("job_id", "provider", "model");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_job_models_job_id_position_key" ON "highlight_job_models"("job_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_stage_runs_job_id_stage_key" ON "highlight_stage_runs"("job_id", "stage");

-- CreateIndex
CREATE INDEX "highlight_work_units_job_id_stage_status_idx" ON "highlight_work_units"("job_id", "stage", "status");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_work_units_job_id_stage_unit_key_key" ON "highlight_work_units"("job_id", "stage", "unit_key");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_assets_relative_path_key" ON "highlight_assets"("relative_path");

-- CreateIndex
CREATE INDEX "highlight_assets_job_id_kind_idx" ON "highlight_assets"("job_id", "kind");

-- CreateIndex
CREATE INDEX "highlight_assets_expires_at_deleted_at_idx" ON "highlight_assets"("expires_at", "deleted_at");

-- CreateIndex
CREATE INDEX "highlight_transcript_segments_job_id_start_ms_idx" ON "highlight_transcript_segments"("job_id", "start_ms");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_transcript_segments_job_id_seq_key" ON "highlight_transcript_segments"("job_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_signal_buckets_job_id_bucket_index_key" ON "highlight_signal_buckets"("job_id", "bucket_index");

-- CreateIndex
CREATE INDEX "highlight_observations_job_id_start_ms_idx" ON "highlight_observations"("job_id", "start_ms");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_observations_job_id_unit_key_model_key_key" ON "highlight_observations"("job_id", "unit_key", "model_key");

-- CreateIndex
CREATE INDEX "highlight_research_notes_job_id_idx" ON "highlight_research_notes"("job_id");

-- CreateIndex
CREATE INDEX "highlight_candidates_job_id_status_rank_idx" ON "highlight_candidates"("job_id", "status", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_candidates_job_id_candidate_key_key" ON "highlight_candidates"("job_id", "candidate_key");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_votes_candidate_id_model_position_key" ON "highlight_votes"("candidate_id", "model_position");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_clips_candidate_id_key" ON "highlight_clips"("candidate_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_clips_job_id_rank_key" ON "highlight_clips"("job_id", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_renditions_clip_id_aspect_render_version_key" ON "highlight_renditions"("clip_id", "aspect", "render_version");

-- CreateIndex
CREATE INDEX "highlight_youtube_accounts_channel_id_idx" ON "highlight_youtube_accounts"("channel_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_youtube_accounts_user_id_channel_id_key" ON "highlight_youtube_accounts"("user_id", "channel_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_oauth_states_state_hash_key" ON "highlight_oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "highlight_oauth_states_expires_at_idx" ON "highlight_oauth_states"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_publications_active_key_key" ON "highlight_publications"("active_key");

-- CreateIndex
CREATE INDEX "highlight_publications_status_next_attempt_at_lease_expires_idx" ON "highlight_publications"("status", "next_attempt_at", "lease_expires_at");

-- CreateIndex
CREATE INDEX "highlight_publications_user_id_created_at_idx" ON "highlight_publications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "highlight_publications_job_id_idx" ON "highlight_publications"("job_id");

-- CreateIndex
CREATE INDEX "highlight_publications_finished_event_pending_at_idx" ON "highlight_publications"("finished_event_pending_at");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_publications_user_id_idempotency_key_rendition_id_key" ON "highlight_publications"("user_id", "idempotency_key", "rendition_id");

-- CreateIndex
CREATE INDEX "highlight_rights_attestations_user_id_job_id_idx" ON "highlight_rights_attestations"("user_id", "job_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_usage_charges_idempotency_key_key" ON "highlight_usage_charges"("idempotency_key");

-- CreateIndex
CREATE INDEX "highlight_usage_charges_job_id_idx" ON "highlight_usage_charges"("job_id");

-- CreateIndex
CREATE INDEX "highlight_usage_charges_user_id_created_at_idx" ON "highlight_usage_charges"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_provider_costs_idempotency_key_key" ON "highlight_provider_costs"("idempotency_key");

-- CreateIndex
CREATE INDEX "highlight_provider_costs_created_at_idx" ON "highlight_provider_costs"("created_at");

-- CreateIndex
CREATE INDEX "highlight_provider_costs_job_id_idx" ON "highlight_provider_costs"("job_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_policy_versions_version_key" ON "highlight_policy_versions"("version");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_policy_versions_active_key_key" ON "highlight_policy_versions"("active_key");

-- CreateIndex
CREATE INDEX "highlight_tombstones_user_id_job_created_at_idx" ON "highlight_tombstones"("user_id", "job_created_at");

-- AddForeignKey
ALTER TABLE "highlight_job_models" ADD CONSTRAINT "highlight_job_models_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_stage_runs" ADD CONSTRAINT "highlight_stage_runs_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_work_units" ADD CONSTRAINT "highlight_work_units_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_assets" ADD CONSTRAINT "highlight_assets_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_transcript_segments" ADD CONSTRAINT "highlight_transcript_segments_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_signal_buckets" ADD CONSTRAINT "highlight_signal_buckets_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_observations" ADD CONSTRAINT "highlight_observations_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_research_notes" ADD CONSTRAINT "highlight_research_notes_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_candidates" ADD CONSTRAINT "highlight_candidates_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_votes" ADD CONSTRAINT "highlight_votes_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "highlight_candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_clips" ADD CONSTRAINT "highlight_clips_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_clips" ADD CONSTRAINT "highlight_clips_candidate_id_fkey" FOREIGN KEY ("candidate_id") REFERENCES "highlight_candidates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_renditions" ADD CONSTRAINT "highlight_renditions_clip_id_fkey" FOREIGN KEY ("clip_id") REFERENCES "highlight_clips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_publications" ADD CONSTRAINT "highlight_publications_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_publications" ADD CONSTRAINT "highlight_publications_rendition_id_fkey" FOREIGN KEY ("rendition_id") REFERENCES "highlight_renditions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "highlight_publications" ADD CONSTRAINT "highlight_publications_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "highlight_youtube_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Range checks Prisma cannot express.
ALTER TABLE "highlight_job_models" ADD CONSTRAINT "highlight_job_models_position_check" CHECK ("position" BETWEEN 0 AND 4);

ALTER TABLE "highlight_votes" ADD CONSTRAINT "highlight_votes_score_check" CHECK ("score" BETWEEN 0 AND 100);

ALTER TABLE "highlight_jobs" ADD CONSTRAINT "highlight_jobs_progress_check" CHECK ("progress_percent" BETWEEN 0 AND 100);
