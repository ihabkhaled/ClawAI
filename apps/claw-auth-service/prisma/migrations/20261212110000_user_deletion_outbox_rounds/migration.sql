-- ADR-293: the account-deletion event is delivered three times (now, +1 h, +24 h) so a consumer that
-- failed, or a write that landed after the first pass, is cleaned up. `round` says which delivery is next.
ALTER TABLE "user_deletion_outbox_events" ADD COLUMN IF NOT EXISTS "round" INTEGER NOT NULL DEFAULT 0;
