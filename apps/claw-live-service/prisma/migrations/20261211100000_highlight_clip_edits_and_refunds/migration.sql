-- ADR-280: a user can re-cut a clip (trim, shape, framing, captions), and a job that delivered no clip
-- is refunded in full. Additive only: no existing row changes and nothing is backfilled.

-- AlterEnum
ALTER TYPE "HighlightRenditionAspect" ADD VALUE IF NOT EXISTS 'SQUARE';

-- CreateEnum
CREATE TYPE "HighlightClipEditStatus" AS ENUM ('QUEUED', 'RENDERING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "highlight_clip_edits" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "clip_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "start_ms" INTEGER NOT NULL,
    "end_ms" INTEGER NOT NULL,
    "aspect" "HighlightRenditionAspect" NOT NULL,
    "framing" TEXT NOT NULL,
    "captions" BOOLEAN NOT NULL,
    "render_version" INTEGER NOT NULL,
    "status" "HighlightClipEditStatus" NOT NULL DEFAULT 'QUEUED',
    "error_code" TEXT,
    "active_key" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "generation" INTEGER NOT NULL DEFAULT 0,
    "lease_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_clip_edits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "highlight_clip_edits_active_key_key" ON "highlight_clip_edits"("active_key");
CREATE INDEX "highlight_clip_edits_clip_id_created_at_idx" ON "highlight_clip_edits"("clip_id", "created_at");
CREATE INDEX "highlight_clip_edits_status_created_at_idx" ON "highlight_clip_edits"("status", "created_at");
CREATE INDEX "highlight_clip_edits_user_id_status_idx" ON "highlight_clip_edits"("user_id", "status");

ALTER TABLE "highlight_clip_edits" ADD CONSTRAINT "highlight_clip_edits_clip_id_fkey"
    FOREIGN KEY ("clip_id") REFERENCES "highlight_clips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "highlight_job_refunds" (
    "job_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "job_created_at" TIMESTAMP(3) NOT NULL,
    "holds" JSONB NOT NULL,
    "refunded_micro_usd" BIGINT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_job_refunds_pkey" PRIMARY KEY ("job_id")
);

CREATE INDEX "highlight_job_refunds_completed_at_next_attempt_at_idx"
    ON "highlight_job_refunds"("completed_at", "next_attempt_at");

-- A job that ends FAILED without one rendered clip is owed its money back. Written by the database in the
-- same transaction as the status, whoever sets it (the engine, an expired pause), so it cannot be lost.
-- "Rendered" means a video file was recorded, even if the user deleted that clip since.
-- SECURITY DEFINER: the restricted worker role ends jobs and may not read the money tables.
CREATE FUNCTION highlight_enroll_job_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path FROM CURRENT AS $refund$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM highlight_renditions r
    JOIN highlight_clips c ON c.id = r.clip_id
    WHERE c.job_id = NEW.id AND r.video_asset_id IS NOT NULL
  ) THEN
    INSERT INTO highlight_job_refunds (job_id, user_id, job_created_at, holds)
    VALUES (
      NEW.id,
      NEW.user_id,
      NEW.created_at,
      COALESCE(
        (
          SELECT jsonb_agg(DISTINCT jsonb_build_object('kind', s.kind, 'reservationKey', s.reservation_key))
          FROM highlight_spend_reservations s
          WHERE s.job_id = NEW.id
        ),
        '[]'::jsonb
      )
    )
    ON CONFLICT (job_id) DO NOTHING;
  END IF;
  RETURN NULL;
END
$refund$;

CREATE TRIGGER highlight_job_refund_enroll
AFTER UPDATE OF status ON highlight_jobs
FOR EACH ROW
WHEN (NEW.status = 'FAILED' AND OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION highlight_enroll_job_refund();
