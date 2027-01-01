-- Thread generations become a metered plan feature (ADR-242). The value is added in its own
-- migration: Postgres cannot use a new enum value inside the transaction that added it.
ALTER TYPE "PlanFeatureKey" ADD VALUE IF NOT EXISTS 'THREAD_GENERATION';
