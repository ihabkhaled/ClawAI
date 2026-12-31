-- An owed charge not collected after 30 days is forgiven (owner 2026-12-11), and a token-priced
-- Enhance call that was not confirmed charged is owed like the others. Additive only: no existing
-- row changes.

-- AlterEnum
ALTER TYPE "LiveOwedOutcome" ADD VALUE IF NOT EXISTS 'FORGIVEN';

-- AlterTable
ALTER TABLE "live_owed_charges" ADD COLUMN "provider" TEXT,
ADD COLUMN "model" TEXT,
ADD COLUMN "prompt_tokens" INTEGER,
ADD COLUMN "completion_tokens" INTEGER;
