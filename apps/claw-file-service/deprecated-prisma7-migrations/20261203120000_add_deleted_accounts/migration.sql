-- CreateTable
CREATE TABLE "deleted_accounts" (
    "account_hash" TEXT NOT NULL,
    "user_id" TEXT,
    "event_id" TEXT NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "purged_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deleted_accounts_pkey" PRIMARY KEY ("account_hash")
);

-- CreateIndex
CREATE INDEX "deleted_accounts_purged_at_next_attempt_at_idx" ON "deleted_accounts"("purged_at", "next_attempt_at");
