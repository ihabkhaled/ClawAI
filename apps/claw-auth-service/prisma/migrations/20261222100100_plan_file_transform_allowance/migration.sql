-- The daily count of files made without AI, per plan (owner decision 2026-12-22): Free 20, Starter 60, Plus 150,
-- Pro 500, Team, Scale and Unlimited 2000. Every other plan that exists today (custom plans) gets the Free
-- number, editable per plan in the admin. A plan created later with no number has no row and uses the
-- `auth.fileTransformsPerDayDefault` setting.
-- ON CONFLICT DO NOTHING: a rule somebody already set is left exactly as it is, and a re-run adds nothing.

-- After a rollback: the rows scripts/rollback/20261222100100_plan_file_transform_allowance.sql put aside come back
-- first, so an administrator's own number wins over the defaults below. On any other run there is nothing here.
DO $$ BEGIN
  IF to_regclass('"rolled_back_plan_feature_rules"') IS NOT NULL THEN
    INSERT INTO "plan_feature_rules" SELECT * FROM "rolled_back_plan_feature_rules" ON CONFLICT DO NOTHING;
    DROP TABLE "rolled_back_plan_feature_rules";
  END IF;
  IF to_regclass('"rolled_back_feature_usage_records"') IS NOT NULL THEN
    INSERT INTO "feature_usage_records" SELECT * FROM "rolled_back_feature_usage_records" ON CONFLICT DO NOTHING;
    DROP TABLE "rolled_back_feature_usage_records";
  END IF;
END $$;

INSERT INTO "plan_feature_rules" ("id", "plan_id", "feature", "access_mode", "limit", "window", "created_at", "updated_at")
SELECT
  'pfr_filetransform_' || p."id",
  p."id",
  'FILE_TRANSFORM'::"PlanFeatureKey",
  'LIMITED'::"PlanFeatureAccessMode",
  CASE p."slug"
    WHEN 'free' THEN 20
    WHEN 'starter' THEN 60
    WHEN 'plus' THEN 150
    WHEN 'pro' THEN 500
    WHEN 'team' THEN 2000
    WHEN 'scale' THEN 2000
    WHEN 'unlimited' THEN 2000
    ELSE 20
  END,
  'DAY'::"PlanFeatureWindow",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "plans" p
ON CONFLICT ("plan_id", "feature") DO NOTHING;
