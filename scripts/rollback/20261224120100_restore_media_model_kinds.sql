-- Only for a database still on Prisma 7: once Prisma 8 has signed it, forgetting the migration does not run it again
-- (docs/11-runbooks/runbook-prisma-8-migration.md).
-- For connector-service going back to an image from before the media kinds (IMAGE, VIDEO, TRANSCRIPTION, DECISION). The
-- values and the code that writes them ship in ONE release, so this is needed even one release back, once a model sync
-- has run. A person runs it, when the older image is up: docs/11-runbooks/runbook-model-kinds-rollback.md.
-- scripts/deploy-prod.sh names it and never runs it.
-- That image's Prisma client refuses a whole query when one row holds a kind it does not know: the model lists fail.
--
-- Nothing is deleted. Such a model shows as TOOL, a kind the old image knows and keeps out of chat, and its real kind
-- waits in a "rolled_back_" table; the event history the same way. A row there goes with its model or its event. The
-- migration is forgotten, so the next release runs it again: it puts the kinds back and drops the tables.
-- Safe to run twice, and when the migration never ran. Values are compared as text: they may not exist.
CREATE TABLE IF NOT EXISTS "rolled_back_connector_models" (
  "model_id" TEXT PRIMARY KEY REFERENCES "connector_models"("id") ON DELETE CASCADE,
  "kind" TEXT NOT NULL
);
WITH "aside" AS (
  INSERT INTO "rolled_back_connector_models" ("model_id", "kind")
  SELECT "id", "kind"::text FROM "connector_models"
  WHERE "kind"::text IN ('IMAGE', 'VIDEO', 'TRANSCRIPTION', 'DECISION')
  ON CONFLICT ("model_id") DO UPDATE SET "kind" = EXCLUDED."kind"
  RETURNING "model_id"
)
UPDATE "connector_models" AS m SET "kind" = 'TOOL' FROM "aside" WHERE m."id" = "aside"."model_id";

CREATE TABLE IF NOT EXISTS "rolled_back_connector_model_events" (
  "event_id" TEXT PRIMARY KEY REFERENCES "connector_model_events"("id") ON DELETE CASCADE,
  "before_kind" TEXT,
  "after_kind" TEXT
);
WITH "aside" AS (
  INSERT INTO "rolled_back_connector_model_events" ("event_id", "before_kind", "after_kind")
  SELECT "id", "before_kind"::text, "after_kind"::text FROM "connector_model_events"
  WHERE "before_kind"::text IN ('IMAGE', 'VIDEO', 'TRANSCRIPTION', 'DECISION')
    OR "after_kind"::text IN ('IMAGE', 'VIDEO', 'TRANSCRIPTION', 'DECISION')
  ON CONFLICT ("event_id") DO NOTHING
  RETURNING "event_id", "before_kind", "after_kind"
)
UPDATE "connector_model_events" AS e
SET
  "before_kind" = CASE WHEN "aside"."before_kind" IN ('IMAGE', 'VIDEO', 'TRANSCRIPTION', 'DECISION') THEN 'TOOL' ELSE e."before_kind" END,
  "after_kind" = CASE WHEN "aside"."after_kind" IN ('IMAGE', 'VIDEO', 'TRANSCRIPTION', 'DECISION') THEN 'TOOL' ELSE e."after_kind" END
FROM "aside" WHERE e."id" = "aside"."event_id";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261224120100_restore_media_model_kinds';
