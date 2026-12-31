-- Only for a database still on Prisma 7: once Prisma 8 has signed it, forgetting the migration does not run it again
-- (docs/11-runbooks/runbook-prisma-8-migration.md).
-- For auth-service going back MORE than one release, to an image from before FILE_TRANSFORM. The release just before the
-- file studio knows the value and needs nothing. A person runs it, once the older image is up:
-- docs/11-runbooks/runbook-convert-worker.md, "Rollback". scripts/deploy-prod.sh names it and never runs it.
-- That image's Prisma client refuses a whole query when one row holds a value it does not know: every plan with such a
-- rule (so no paid feature can be read), and the administrators' usage page.
--
-- Nothing is lost: the rows move to two "rolled_back_" tables, so an administrator's own number and what each user has
-- used today come back. A row there still goes with its plan or its account. The migration is forgotten, so the next
-- release runs it again: it puts the rows back and drops the tables.
-- Safe to run twice, and when the migration never ran. Values are compared as text: they may not exist.
CREATE TABLE IF NOT EXISTS "rolled_back_plan_feature_rules" (
  LIKE "plan_feature_rules",
  PRIMARY KEY ("id"),
  FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE
);
WITH "aside" AS (
  DELETE FROM "plan_feature_rules" WHERE "feature"::text = 'FILE_TRANSFORM' RETURNING *
)
INSERT INTO "rolled_back_plan_feature_rules" SELECT * FROM "aside" ON CONFLICT DO NOTHING;

-- "feature_usage_records" itself has no foreign key: a row whose account is already gone is not kept, or it would stop
-- the whole file here.
CREATE TABLE IF NOT EXISTS "rolled_back_feature_usage_records" (
  LIKE "feature_usage_records",
  PRIMARY KEY ("id"),
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
WITH "aside" AS (
  DELETE FROM "feature_usage_records" WHERE "feature"::text = 'FILE_TRANSFORM' RETURNING *
)
INSERT INTO "rolled_back_feature_usage_records"
SELECT "aside".* FROM "aside" JOIN "users" ON "users"."id" = "aside"."user_id"
ON CONFLICT DO NOTHING;

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261222100100_plan_file_transform_allowance';
