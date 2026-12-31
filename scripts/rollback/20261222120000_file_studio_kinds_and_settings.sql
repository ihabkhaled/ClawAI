-- Only for a database still on Prisma 7: once Prisma 8 has signed it, forgetting the migration does not run it again
-- (docs/11-runbooks/runbook-prisma-8-migration.md).
-- For file-generation-service going back MORE than one release, to an image from before the new formats and kinds. The
-- release just before the file studio knows them and needs nothing. A person runs it, once the older image is up:
-- docs/11-runbooks/runbook-convert-worker.md, "Rollback". scripts/deploy-prod.sh names it and never runs it.
-- That image's Prisma client refuses a whole query when one row holds a format it does not know: the user's file list,
-- the file's card and download, and the sweep that deletes expired bytes all fail.
--
-- Nothing is deleted. What the old image cannot work with is put aside in "rolled_back_file_generations", and the row
-- stays in a form it reads, so the file still downloads, still expires on time and still goes with its account:
--   * a new format shows as TXT and the name keeps its own ending ("book.epub.txt"; the bytes and type are unchanged);
--   * a file made from a specification (every kind but DOCUMENT) loses its content for now: the old image would write
--     that specification into a file. Its rebuild answers "nothing to rebuild from" instead. For the same reason a job
--     that is not finished becomes TXT: with no content the old image's retry fails and stores nothing.
-- The migration is forgotten, so the next release runs it again; it puts everything back and drops the table.
-- Safe to run twice, and when the migration never ran. Values are compared as text: they may not exist.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'file_generations' AND column_name = 'kind'
  ) THEN
    CREATE TABLE IF NOT EXISTS "rolled_back_file_generations" (
      "generation_id" TEXT PRIMARY KEY REFERENCES "file_generations"("id") ON DELETE CASCADE,
      "format" TEXT NOT NULL,
      "filename" TEXT,
      "content" TEXT
    );

    WITH "aside" AS (
      INSERT INTO "rolled_back_file_generations" ("generation_id", "format", "filename", "content")
      SELECT "id", "format"::text, "filename", "content"
      FROM "file_generations"
      WHERE "kind"::text <> 'DOCUMENT'
        OR "format"::text IN ('ICS', 'VCF', 'SRT', 'VTT', 'IPYNB', 'TEX', 'EPUB', 'STL', 'ODT', 'RTF', 'PNG', 'SVG')
      ON CONFLICT ("generation_id") DO NOTHING
      RETURNING "generation_id", "format"
    )
    UPDATE "file_generations" AS g
    SET
      "content" = NULL,
      "format" = CASE WHEN "shown"."keeps_format" THEN g."format" ELSE 'TXT' END,
      "filename" = CASE
        WHEN "shown"."keeps_format" THEN g."filename"
        ELSE COALESCE(g."filename", 'file.' || lower("shown"."format")) || '.txt'
      END
    FROM (
      SELECT a."generation_id", a."format",
        r."status"::text = 'COMPLETED' AND a."format" IN ('TXT', 'MD', 'PDF', 'DOCX', 'CSV', 'JSON', 'HTML', 'XLSX', 'PPTX', 'ZIP')
          AS "keeps_format"
      FROM "aside" a JOIN "file_generations" r ON r."id" = a."generation_id"
    ) AS "shown"
    WHERE g."id" = "shown"."generation_id";
  END IF;
END $$;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222120000_file_studio_kinds_and_settings';
