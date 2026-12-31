-- ADR-250: an unusable model reply is not charged to the user. Additive only: safe on production
-- data, and the previous image keeps working because every new column is optional or has a default.

-- The chat hold of a usable reply between its record and its charge.
ALTER TABLE "highlight_model_calls" ADD COLUMN "pending_settlement" JSONB;

-- What the platform paid for calls to a user's pick that the user is not charged for.
ALTER TABLE "highlight_provider_costs" ADD COLUMN "absorbed_user_id" TEXT;
ALTER TABLE "highlight_provider_costs" ADD COLUMN "unusable_reply" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "highlight_provider_costs_absorbed_user_id_created_at_idx"
  ON "highlight_provider_costs" ("absorbed_user_id", "created_at");
