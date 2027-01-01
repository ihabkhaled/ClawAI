-- One client dimension (shared meter, batch M2).
--
-- Additive and idempotent. Presence per app: one row per (user, client), deleted
-- with the account. The usage column is nullable with no default and nothing is
-- backfilled: NULL means the app is unknown, which is true of every older row.
-- No row is deleted or rewritten.
CREATE TABLE IF NOT EXISTS "user_client_presence" (
  "user_id" TEXT NOT NULL,
  "client" "SessionClientKind" NOT NULL,
  "last_seen_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_client_presence_pkey" PRIMARY KEY ("user_id", "client")
);

CREATE INDEX IF NOT EXISTS "user_client_presence_client_last_seen_at_idx"
  ON "user_client_presence"("client", "last_seen_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_client_presence_user_id_fkey'
  ) THEN
    ALTER TABLE "user_client_presence"
      ADD CONSTRAINT "user_client_presence_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "weighted_usage_records" ADD COLUMN IF NOT EXISTS "client_kind" "SessionClientKind";
