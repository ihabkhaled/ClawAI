-- Vendor tools: the price of one provider-run code execution, apart from plugin tool turns (tool_call) and web search.
-- Null = no price published (the tool is not sent); 0 = a known zero (tokens only).
ALTER TABLE "model_cost_versions" ADD COLUMN IF NOT EXISTS "code_run_per_unit_micro_usd" BIGINT;
