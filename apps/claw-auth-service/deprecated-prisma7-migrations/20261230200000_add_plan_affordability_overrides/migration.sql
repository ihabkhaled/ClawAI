-- Additive: an older image ignores both columns.
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "affordability_show" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "plans" ADD COLUMN IF NOT EXISTS "affordability_hide" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
