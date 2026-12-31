-- ADR-254: which kind of source a job reads, and the upload an UPLOAD job takes its file from.
-- Additive and safe on production data: every existing job is a LINK. The worker's table-level SELECT on
-- highlight_jobs already covers both columns, and neither is in its UPDATE list.
ALTER TABLE "highlight_jobs" ADD COLUMN "source_kind" "HighlightSourceKind" NOT NULL DEFAULT 'LINK';
ALTER TABLE "highlight_jobs" ADD COLUMN "source_upload_id" TEXT;

-- One upload feeds one job (NULLs never collide).
CREATE UNIQUE INDEX "highlight_jobs_source_upload_id_key" ON "highlight_jobs" ("source_upload_id");
