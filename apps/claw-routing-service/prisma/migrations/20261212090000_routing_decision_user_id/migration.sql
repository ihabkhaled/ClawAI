-- Account deletion: a routing decision keeps up to 2000 characters of the prompt, and nothing said whose
-- prompt it was. The sender is now recorded so a deleted account's decisions can be found and wiped.
-- Existing rows stay null: they cannot be attributed after the fact.
ALTER TABLE "routing_decisions" ADD COLUMN "user_id" TEXT;
CREATE INDEX "routing_decisions_user_id_idx" ON "routing_decisions"("user_id");
