-- A price for one Deep research job above the plan's monthly count, set per plan (PLAN.md question B2).
--
-- NULL = the plan uses the one global price (the auth.deepResearchOveragePriceMicroUsd setting), which is
-- what every existing plan keeps, so this migration changes no price. A number is micro-USD (1,000,000 =
-- $1.00) and is held to the same bounds as the global setting, so a typo cannot make a job free or absurd.
ALTER TABLE "plans"
  ADD COLUMN "deep_research_overage_price_micro_usd" INTEGER,
  ADD CONSTRAINT "plans_deep_research_overage_price_bounds"
    CHECK ("deep_research_overage_price_micro_usd" IS NULL
      OR "deep_research_overage_price_micro_usd" BETWEEN 100000 AND 50000000);
