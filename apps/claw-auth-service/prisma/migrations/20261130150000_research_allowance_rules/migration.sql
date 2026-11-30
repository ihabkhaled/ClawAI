-- research-service now reserves WEB_SEARCH and WEB_FETCH before the work, so a plan's rule for
-- them is enforced. Plans created in the admin editor never got one. Give every plan that lacks a
-- rule an uncapped one, which is what it could do until now. ON CONFLICT DO NOTHING: a rule that
-- already exists (ENABLED, LIMITED or DISABLED) is left exactly as it is, and a re-run adds nothing.
INSERT INTO "plan_feature_rules" ("id", "plan_id", "feature", "access_mode", "limit", "window", "created_at", "updated_at")
SELECT
  'pfr_' || lower(f."feature") || '_' || p."id",
  p."id",
  f."feature"::"PlanFeatureKey",
  'ENABLED'::"PlanFeatureAccessMode",
  NULL,
  'MONTH'::"PlanFeatureWindow",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "plans" p
CROSS JOIN (VALUES ('WEB_SEARCH'), ('WEB_FETCH')) AS f("feature")
ON CONFLICT ("plan_id", "feature") DO NOTHING;
