-- Why a Deep research top-up was refused, so a repeat of the same approval gets the same answer.
-- Additive: nullable, no default. No released image writes this table yet.
ALTER TABLE "deep_research_budget_extensions" ADD COLUMN "refusal" VARCHAR(20);
