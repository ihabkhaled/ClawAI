-- New accounts start on ASK (ADR-161 amendment 2026-12-12). Only the column DEFAULT changes:
-- every existing row keeps the value it has (FALLBACK, shown as "Auto-free"), so nobody's
-- behaviour moves. Idempotent.

ALTER TABLE "users" ALTER COLUMN "credit_fallback_mode" SET DEFAULT 'ASK';
