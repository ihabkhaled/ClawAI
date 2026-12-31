-- Puts back the media kinds that scripts/rollback/20261224120100_restore_media_model_kinds.sql set aside. Without that
-- file there is nothing to do. It is its own migration because PostgreSQL cannot use an enum value in the transaction
-- that adds it (20261224120000_model_kinds_for_media). A kind a sync or a person changed since is kept.
DO $$ BEGIN
  IF to_regclass('"rolled_back_connector_models"') IS NOT NULL THEN
    UPDATE "connector_models" AS m
    SET "kind" = a."kind"::"ModelKind"
    FROM "rolled_back_connector_models" AS a
    WHERE m."id" = a."model_id" AND m."kind"::text = 'TOOL';
    DROP TABLE "rolled_back_connector_models";
  END IF;
  IF to_regclass('"rolled_back_connector_model_events"') IS NOT NULL THEN
    UPDATE "connector_model_events" AS e
    SET "before_kind" = a."before_kind"::"ModelKind", "after_kind" = a."after_kind"::"ModelKind"
    FROM "rolled_back_connector_model_events" AS a
    WHERE e."id" = a."event_id";
    DROP TABLE "rolled_back_connector_model_events";
  END IF;
END $$;
