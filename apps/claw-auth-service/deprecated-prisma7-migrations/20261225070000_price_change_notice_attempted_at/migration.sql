-- Retries are spaced from the last try, and a mail stuck in SENDING is seen by its age. Additive.
ALTER TABLE "price_change_notices" ADD COLUMN "attempted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
