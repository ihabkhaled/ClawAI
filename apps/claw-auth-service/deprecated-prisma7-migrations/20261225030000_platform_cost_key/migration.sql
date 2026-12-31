-- A reported platform cost is unique per request id. Additive: existing rows keep NULL.
ALTER TABLE "weighted_usage_records" ADD COLUMN "platform_cost_key" TEXT;
CREATE UNIQUE INDEX "weighted_usage_records_platform_cost_key_key" ON "weighted_usage_records" ("platform_cost_key");
