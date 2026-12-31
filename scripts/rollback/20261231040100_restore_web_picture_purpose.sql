-- Only for a database still on Prisma 7: once Prisma 8 has signed it, forgetting the migration does not run it again
-- (docs/11-runbooks/runbook-prisma-8-migration.md).
-- For file-service going back to an image from before picture cards (WEB_PICTURE, ADR-359). Needed only when
-- chat.answerPictures.enabled was on: no other code writes such rows. A person runs it, once the older image is up:
-- docs/11-runbooks/runbook-web-picture-rollback.md. scripts/deploy-prod.sh names it and never runs it.
-- That image's Prisma client refuses a whole query when one row holds a purpose it does not know.
--
-- Nothing is deleted. Such a file shows as IMAGE_MASK, which the older image knows and keeps out of every list, and it
-- still expires on its day. The real purpose waits in a "rolled_back_" table; a row there goes with its file. The
-- migration is forgotten, so the next release runs it again: it puts the purpose back and drops the table.
-- Safe to run twice, and when the migration never ran. Values are compared as text: they may not exist.
CREATE TABLE IF NOT EXISTS "rolled_back_files" (
  "file_id" TEXT PRIMARY KEY REFERENCES "files"("id") ON DELETE CASCADE,
  "purpose" TEXT NOT NULL
);
WITH "aside" AS (
  INSERT INTO "rolled_back_files" ("file_id", "purpose")
  SELECT "id", "purpose"::text FROM "files" WHERE "purpose"::text = 'WEB_PICTURE'
  ON CONFLICT ("file_id") DO UPDATE SET "purpose" = EXCLUDED."purpose"
  RETURNING "file_id"
)
UPDATE "files" AS f SET "purpose" = 'IMAGE_MASK' FROM "aside" WHERE f."id" = "aside"."file_id";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261231040100_restore_web_picture_purpose';
