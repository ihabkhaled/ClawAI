-- Highlight Studio uses the user's daily token allowance (ADR-257). Additive only: one new value of
-- the pause-reason enum and one new table. No existing row is read or rewritten, and no job is
-- paused by this migration. Applying it before the new code is safe (nothing reads the value or
-- the table); the new code needs it.

-- AlterEnum
ALTER TYPE "HighlightPauseReason" ADD VALUE IF NOT EXISTS 'TOKENS';

-- CreateEnum
CREATE TYPE "HighlightTokenHoldState" AS ENUM ('PENDING', 'OPEN', 'SETTLING', 'SETTLED', 'RELEASED');

-- CreateTable
CREATE TABLE "highlight_token_holds" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "hold_key" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "state" "HighlightTokenHoldState" NOT NULL DEFAULT 'PENDING',
    "generation" INTEGER NOT NULL,
    "estimated_tokens" INTEGER NOT NULL,
    "held_tokens" INTEGER,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_token_holds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "highlight_token_holds_hold_key_key" ON "highlight_token_holds"("hold_key");

-- CreateIndex
CREATE INDEX "highlight_token_holds_job_id_state_idx" ON "highlight_token_holds"("job_id", "state");

-- CreateIndex
CREATE INDEX "highlight_token_holds_state_created_at_idx" ON "highlight_token_holds"("state", "created_at");

-- Checks Prisma cannot express: no negative figure, and a settled row names what it used.
ALTER TABLE "highlight_token_holds" ADD CONSTRAINT "highlight_token_holds_amounts_check" CHECK ("estimated_tokens" >= 0 AND ("held_tokens" IS NULL OR "held_tokens" >= 0) AND ("input_tokens" IS NULL OR "input_tokens" >= 0) AND ("output_tokens" IS NULL OR "output_tokens" >= 0) AND "generation" >= 0);

ALTER TABLE "highlight_token_holds" ADD CONSTRAINT "highlight_token_holds_settled_check" CHECK ("state" <> 'SETTLED' OR ("input_tokens" IS NOT NULL AND "output_tokens" IS NOT NULL));
