-- ADR-308: an administrator can switch a provider template off (it is no longer offered when adding a provider).
-- Additive only: one defaulted column. Every existing template stays on, no provider row is touched.
ALTER TABLE "search_provider_templates" ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;
