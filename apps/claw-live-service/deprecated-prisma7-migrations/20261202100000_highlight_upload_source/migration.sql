-- ADR-254: a Highlight job can start from a video file the user uploads. Additive: two new types and
-- one new table; nothing existing is touched. The table is the API role's alone (the highlight worker
-- has no grant on it), and a row holds no file name.
CREATE TYPE "HighlightSourceKind" AS ENUM ('LINK', 'UPLOAD');

CREATE TYPE "HighlightUploadStatus" AS ENUM (
  'UPLOADING',
  'VALIDATING',
  'READY',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'CONSUMED'
);

CREATE TABLE "highlight_uploads" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "status" "HighlightUploadStatus" NOT NULL DEFAULT 'UPLOADING',
  "extension" TEXT NOT NULL,
  "size_bytes" BIGINT NOT NULL,
  "chunk_bytes" INTEGER NOT NULL,
  "total_chunks" INTEGER NOT NULL,
  "received" BYTEA NOT NULL,
  "failure_code" TEXT,
  "duration_ms" INTEGER,
  "width" INTEGER,
  "height" INTEGER,
  "sha256" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "highlight_uploads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "highlight_uploads_size_check" CHECK ("size_bytes" > 0 AND "chunk_bytes" > 0 AND "total_chunks" > 0)
);

CREATE INDEX "highlight_uploads_user_id_created_at_idx" ON "highlight_uploads" ("user_id", "created_at");
CREATE INDEX "highlight_uploads_status_updated_at_idx" ON "highlight_uploads" ("status", "updated_at");
