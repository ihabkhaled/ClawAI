-- The price change email: what was sent to whom, and the unique keys that stop a second one. Additive.
CREATE TYPE "PriceChangeNoticeStatus" AS ENUM ('SENDING', 'SENT', 'FAILED');

CREATE TABLE "price_change_notices" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "assignment_id" TEXT NOT NULL,
  "new_price_version_id" TEXT NOT NULL,
  "old_price_version_id" TEXT NOT NULL,
  "old_amount_minor" INTEGER NOT NULL,
  "new_amount_minor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL,
  "period_end" TIMESTAMP(3) NOT NULL,
  "status" "PriceChangeNoticeStatus" NOT NULL DEFAULT 'SENDING',
  "attempts" INTEGER NOT NULL DEFAULT 1,
  "failure_code" TEXT,
  "sent_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "price_change_notices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "price_change_notices_user_id_new_price_version_id_key"
  ON "price_change_notices"("user_id", "new_price_version_id");
CREATE UNIQUE INDEX "price_change_notices_user_id_period_end_new_amount_minor_key"
  ON "price_change_notices"("user_id", "period_end", "new_amount_minor");
