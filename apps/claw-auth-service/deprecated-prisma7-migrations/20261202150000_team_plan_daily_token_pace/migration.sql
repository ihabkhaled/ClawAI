-- Owner decision 2026-12-02: the Team plan's token pace was lower than Free, Starter and Pro (1.25M a day
-- against 1M to 4M after those plans were raised). It becomes 6M a day, 42M a week and 180M a month, the same
-- 7x and 30x shape every other plan has. The monthly provider cost ceiling ($12.50) is NOT changed, so the
-- money the plan can spend stays bounded by it. The catalog seeder preserves administrator edits, so a
-- migration applies this to existing installations; it moves a row only while it still holds the old values.
UPDATE "plans"
SET
  "daily_token_quota" = 6000000,
  "weekly_token_quota" = 42000000,
  "monthly_token_quota" = 180000000,
  "updated_at" = CURRENT_TIMESTAMP
WHERE "slug" = 'team'
  AND "daily_token_quota" = 1250000
  AND "weekly_token_quota" = 5000000
  AND "monthly_token_quota" = 12500000;
