-- Files made without AI (convert, edit, trim, merge, zip) become a counted plan feature: no tokens, a number
-- per UTC day. The value is added in its own migration: Postgres cannot use a new enum value inside the
-- transaction that added it.
ALTER TYPE "PlanFeatureKey" ADD VALUE IF NOT EXISTS 'FILE_TRANSFORM';
