-- Additive: marks a speech-to-text call that never answered, whose cost is a bounded estimate.
-- Existing rows are measurements, so the default is false. A table-level grant already covers the
-- highlight worker's INSERT.
ALTER TABLE "live_provider_costs" ADD COLUMN "estimated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "highlight_provider_costs" ADD COLUMN "estimated" BOOLEAN NOT NULL DEFAULT false;
