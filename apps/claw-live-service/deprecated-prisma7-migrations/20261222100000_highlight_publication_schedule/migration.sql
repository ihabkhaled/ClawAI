-- Spaced scheduled publishing (ADR-313): when an upload goes public, the gap kept when it has to
-- move, and the fingerprint of the requested schedule. Additive; existing uploads are unscheduled.
ALTER TABLE "highlight_publications"
  ADD COLUMN "publish_at" TIMESTAMP(3),
  ADD COLUMN "schedule_gap_minutes" INTEGER,
  ADD COLUMN "schedule_hash" TEXT;

CREATE INDEX "highlight_publications_account_id_publish_at_idx"
  ON "highlight_publications" ("account_id", "publish_at");
