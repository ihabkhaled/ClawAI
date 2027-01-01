-- A shared answer that was stopped or cut at its length limit says so. Existing snapshots get it when republished.
ALTER TABLE "chat_share_messages" ADD COLUMN "answer_stopped" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "chat_share_messages" ADD COLUMN "answer_truncated" BOOLEAN NOT NULL DEFAULT false;

-- Deleting a chat used to leave its public link readable, and no owner route could close it any more.
UPDATE "chat_shares" AS share
SET "status" = 'REVOKED',
    "visibility" = 'PRIVATE',
    "ads_eligible" = false,
    "index_eligible" = false,
    "revoked_at" = CURRENT_TIMESTAMP,
    "updated_at" = CURRENT_TIMESTAMP
WHERE share."status" = 'ACTIVE'
  AND NOT EXISTS (SELECT 1 FROM "chat_threads" AS thread WHERE thread."id" = share."thread_id");
