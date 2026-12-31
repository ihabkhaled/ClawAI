-- Deep research becomes a metered plan feature (one job = one count). The value is added in its
-- own migration: Postgres cannot use a new enum value inside the transaction that added it.
ALTER TYPE "PlanFeatureKey" ADD VALUE IF NOT EXISTS 'DEEP_RESEARCH';
