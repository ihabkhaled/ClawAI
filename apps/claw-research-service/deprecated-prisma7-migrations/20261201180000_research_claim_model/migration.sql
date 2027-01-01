-- ADR-252: the claim comparison's model calls on the cost ledger, its daily platform limit, and who
-- matched each claim and sentence. Additive with defaults: safe on existing rows.
ALTER TABLE "research_cost_entries"
  ADD COLUMN "modelCalls" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "modelInputTokens" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "modelOutputTokens" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "modelCostMicroUsd" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "modelHeldMicroUsd" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "research_governance_config"
  ADD COLUMN "claimCheckDailyCapMicroUsd" INTEGER NOT NULL DEFAULT 1000000;

ALTER TABLE "research_claims" ADD COLUMN "assessedBy" TEXT NOT NULL DEFAULT 'CODE';

ALTER TABLE "research_claim_evidence" ADD COLUMN "matchedBy" TEXT NOT NULL DEFAULT 'CODE';
