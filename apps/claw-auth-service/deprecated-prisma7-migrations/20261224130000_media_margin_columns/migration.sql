-- The media margin (setting auth.mediaMarginBps) is stored beside the vendor cost, so both can be read for any call.
-- Only additions: two nullable columns. actual_cost_micro_usd keeps meaning "what the vendor charged us".
ALTER TABLE "weighted_usage_records" ADD COLUMN "media_margin_bps" INTEGER;
ALTER TABLE "weighted_usage_records" ADD COLUMN "charged_micro_usd" BIGINT;
