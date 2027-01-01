-- Highlight Studio contract fixes (review of work package 1, 2026-11-29). Adds only: a column with a
-- default, two tables, three indexes and range checks. No existing row is rewritten.

-- Phases: a stage's units run in waves; phase k + 1 starts only after every phase-k unit has ended.
-- AlterTable
ALTER TABLE "highlight_work_units" ADD COLUMN     "phase" INTEGER NOT NULL DEFAULT 0;

-- The unit lookups now filter by phase as well.
-- DropIndex
DROP INDEX "highlight_work_units_job_id_stage_status_idx";

-- CreateTable
CREATE TABLE "highlight_youtube_user_quota_days" (
    "user_id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "insert_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_youtube_user_quota_days_pkey" PRIMARY KEY ("user_id","day")
);

-- CreateTable
CREATE TABLE "highlight_model_calls" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "stage" "HighlightStage" NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "reply" JSONB NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "charged_micro_usd" BIGINT NOT NULL,
    "cost_disclosed" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_model_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "highlight_work_units_job_id_stage_phase_status_idx" ON "highlight_work_units"("job_id", "stage", "phase", "status");

-- CreateIndex
CREATE INDEX "highlight_youtube_user_quota_days_day_idx" ON "highlight_youtube_user_quota_days"("day");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_model_calls_request_id_key" ON "highlight_model_calls"("request_id");

-- CreateIndex
CREATE INDEX "highlight_model_calls_job_id_idx" ON "highlight_model_calls"("job_id");

-- CreateIndex
CREATE INDEX "highlight_publications_rendition_id_idx" ON "highlight_publications"("rendition_id");

-- CreateIndex
CREATE INDEX "highlight_publications_account_id_status_idx" ON "highlight_publications"("account_id", "status");

-- AddForeignKey
ALTER TABLE "highlight_model_calls" ADD CONSTRAINT "highlight_model_calls_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Range checks Prisma cannot express. The day keys are Pacific dates built by highlightQuotaDay.
ALTER TABLE "highlight_work_units" ADD CONSTRAINT "highlight_work_units_phase_check" CHECK ("phase" >= 0);

ALTER TABLE "highlight_youtube_quota_days" ADD CONSTRAINT "highlight_youtube_quota_days_day_check" CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

ALTER TABLE "highlight_youtube_user_quota_days" ADD CONSTRAINT "highlight_youtube_user_quota_days_day_check" CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');

ALTER TABLE "highlight_model_calls" ADD CONSTRAINT "highlight_model_calls_charged_check" CHECK ("charged_micro_usd" >= 0);
