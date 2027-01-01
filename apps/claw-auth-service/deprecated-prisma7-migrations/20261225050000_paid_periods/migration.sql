-- A paid plan's credit and money limit run in monthly steps from the payment. Additive and nullable: an empty
-- column keeps the calendar month, so no existing row and no row written by an older release changes.
ALTER TABLE "user_plan_assignments"
  ADD COLUMN "paid_period_anchor_at" TIMESTAMP(3),
  ADD COLUMN "paid_through_at" TIMESTAMP(3),
  ADD COLUMN "paid_refunded_at" TIMESTAMP(3);

ALTER TABLE "user_credit_wallets" ADD COLUMN "paid_period_start_at" TIMESTAMP(3);
