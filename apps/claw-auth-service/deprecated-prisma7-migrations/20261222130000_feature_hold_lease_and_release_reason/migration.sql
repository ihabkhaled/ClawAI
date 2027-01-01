-- A hold says why it was given back, so a handed-over or stopped file is not counted as a failed one, and carries the
-- lease of the run that owns it, so a repeat can tell a running file from one whose server died.
-- Three nullable columns with no default: existing rows are not rewritten, and the previous version, which names its
-- columns, reads and writes the table as before. A row without them behaves as it did.
CREATE TYPE "FeatureReleaseReason" AS ENUM ('HANDED_OVER', 'CANCELLED');

ALTER TABLE "feature_usage_records"
  ADD COLUMN "release_reason" "FeatureReleaseReason",
  ADD COLUMN "lease_owner" TEXT,
  ADD COLUMN "lease_expires_at" TIMESTAMP(3);
