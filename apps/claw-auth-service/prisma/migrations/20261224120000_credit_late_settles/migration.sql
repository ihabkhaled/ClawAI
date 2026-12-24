-- A settle that arrives after the sweeper gave its hold back is booked once, and the item is kept so an admin can see
-- what was charged and what the wallet could not cover. Only an addition: the previous release never reads this table.
CREATE TABLE "credit_late_settles" (
  "id" TEXT NOT NULL,
  "reservation_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'PENDING',
  "actual_micro_usd" BIGINT NOT NULL,
  "charged_micro_usd" BIGINT NOT NULL DEFAULT 0,
  "shortfall_micro_usd" BIGINT NOT NULL DEFAULT 0,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error_code" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "booked_at" TIMESTAMP(3),

  CONSTRAINT "credit_late_settles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "credit_late_settles_reservation_id_key" ON "credit_late_settles"("reservation_id");
CREATE INDEX "credit_late_settles_state_created_at_idx" ON "credit_late_settles"("state", "created_at");
CREATE INDEX "credit_late_settles_user_id_idx" ON "credit_late_settles"("user_id");
