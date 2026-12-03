-- ADR-259: an uploaded video is checked (virus scan, magic bytes, ffprobe) in the isolated highlight worker, not in the
-- API container. Additive: ten nullable or defaulted columns on highlight_uploads; nothing is dropped or retyped.
-- The API queues the check with the caller's limits, the worker claims it with a lease and a fence (like a job),
-- and `scanned_at` is set only by a clean scan, so a READY row without it is never handed out.
ALTER TABLE "highlight_uploads"
  ADD COLUMN IF NOT EXISTS "check_max_seconds" INTEGER,
  ADD COLUMN IF NOT EXISTS "check_max_height" INTEGER,
  ADD COLUMN IF NOT EXISTS "check_max_bytes" BIGINT,
  ADD COLUMN IF NOT EXISTS "check_queued_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "check_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "check_generation" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "check_lease_owner" TEXT,
  ADD COLUMN IF NOT EXISTS "check_lease_expires_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "check_retry_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "scanned_at" TIMESTAMP(3);

-- Uploads that an older image validated (or was validating) were never scanned. A file nobody has taken yet is
-- refused (its owner starts it again; the API's sweeper removes the file); a file a job already took keeps working.
-- Idempotent: after the first run no such row is left.
UPDATE "highlight_uploads" AS u
   SET "status" = 'REJECTED',
       "failure_code" = 'HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE',
       "updated_at" = CURRENT_TIMESTAMP
 WHERE u."scanned_at" IS NULL
   AND u."check_queued_at" IS NULL
   AND u."status" IN ('VALIDATING', 'READY')
   AND NOT EXISTS (SELECT 1 FROM "highlight_jobs" AS j WHERE j."source_upload_id" = u."id");
