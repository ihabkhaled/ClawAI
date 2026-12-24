-- Run ledger (additive only): one claim per non-READ tool call of one user request, so a change happens once.

-- CreateEnum
CREATE TYPE "RunClaimState" AS ENUM ('CLAIMED', 'SETTLED');

-- CreateTable
CREATE TABLE "plugin_run_claims" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "target_key" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "owner_id" TEXT NOT NULL,
    "call_id" TEXT NOT NULL,
    "state" "RunClaimState" NOT NULL DEFAULT 'CLAIMED',
    "outcome" TEXT,
    "error_code" TEXT,
    "unknown" BOOLEAN NOT NULL DEFAULT false,
    "content" TEXT,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "owner_key" TEXT,

    CONSTRAINT "plugin_run_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plugin_run_claims_owner_key_key" ON "plugin_run_claims"("owner_key");

-- CreateIndex
CREATE INDEX "plugin_run_claims_user_id_run_id_idx" ON "plugin_run_claims"("user_id", "run_id");

-- CreateIndex
CREATE INDEX "plugin_run_claims_expires_at_idx" ON "plugin_run_claims"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "plugin_run_claims_user_id_run_id_target_key_tool_name_ordin_key" ON "plugin_run_claims"("user_id", "run_id", "target_key", "tool_name", "ordinal");
