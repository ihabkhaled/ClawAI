-- The plan and share rate each wallet's current grant was made at, so an admin editing a plan's rate never takes
-- back (or adds to) credit already granted. Only additions: two nullable columns, then a backfill from the plan
-- each user is on now. A wallet left NULL is read at the plan's current rate, as before this change.
ALTER TABLE "user_credit_wallets" ADD COLUMN "period_grant_plan_id" TEXT;
ALTER TABLE "user_credit_wallets" ADD COLUMN "period_grant_percent_bps" INTEGER;

UPDATE "user_credit_wallets" AS w
SET "period_grant_plan_id" = p."id",
    "period_grant_percent_bps" = p."payg_credit_percent_bps"
FROM "users" AS u
JOIN "plans" AS p ON p."id" = u."active_plan_id"
WHERE u."id" = w."user_id";
