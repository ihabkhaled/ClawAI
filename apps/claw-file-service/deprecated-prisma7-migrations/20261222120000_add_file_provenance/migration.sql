-- Where a file's content first came from (upload, generated, link, platform). Every file made from it keeps it,
-- so a copy cannot lose the origin of its source. Additive and nullable: null is an ordinary upload, and a
-- release that does not know the column still writes rows.
ALTER TABLE "files" ADD COLUMN IF NOT EXISTS "provenance" JSONB;
