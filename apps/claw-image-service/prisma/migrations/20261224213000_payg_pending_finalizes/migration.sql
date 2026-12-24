-- image-service: unconfirmed settles kept in the database so a restart or deploy cannot lose a charge (shared-entitlements
-- PaygFinalizeStore). Additive and idempotent: one new table, nothing existing is touched. Holds ids and counts only.
CREATE TABLE IF NOT EXISTS "payg_pending_finalizes" (
    "reservation_id" VARCHAR(64) NOT NULL,
    "body" TEXT NOT NULL,
    "hold" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "first_failed_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payg_pending_finalizes_pkey" PRIMARY KEY ("reservation_id")
);

CREATE INDEX IF NOT EXISTS "payg_pending_finalizes_created_at_idx" ON "payg_pending_finalizes"("created_at");
