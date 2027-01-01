-- When the sweep last made sure that a refused Deep research top-up keeps no money (NULL = not looked at yet).
-- Additive: nullable, no default. No job that can have a top-up is started yet.
ALTER TABLE "deep_research_budget_extensions" ADD COLUMN "refund_checked_at" TIMESTAMP(3);

CREATE INDEX "deep_research_budget_extensions_state_refund_checked_at_idx" ON "deep_research_budget_extensions"("state", "refund_checked_at");
