-- A third credit setting, ASK (ADR-161 amendment 2026-12-12). The value is added alone in
-- this migration: PostgreSQL does not let a value added in a transaction be used in the same
-- transaction, so the new column default is the next migration. Idempotent.

ALTER TYPE "CreditFallbackMode" ADD VALUE IF NOT EXISTS 'ASK';
