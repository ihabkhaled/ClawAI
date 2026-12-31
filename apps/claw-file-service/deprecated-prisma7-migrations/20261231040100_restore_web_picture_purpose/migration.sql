-- Puts back the purpose that scripts/rollback/20261231040100_restore_web_picture_purpose.sql set aside (picture cards, ADR-359).
-- Without that file there is nothing to do. It is its own migration because PostgreSQL cannot use an enum value in the
-- transaction that adds it.
DO $$ BEGIN
  IF to_regclass('"rolled_back_files"') IS NOT NULL THEN
    UPDATE "files" AS f
    SET "purpose" = s."purpose"::"FilePurpose"
    FROM "rolled_back_files" AS s
    WHERE f."id" = s."file_id" AND f."purpose"::text = 'IMAGE_MASK';
    DROP TABLE "rolled_back_files";
  END IF;
END $$;
