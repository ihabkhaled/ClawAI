-- ADR-307, ADR-308: new values of existing enums. In a migration of their own because PostgreSQL cannot use an enum
-- value in the transaction that adds it. Additive and idempotent; no row changes.
ALTER TYPE "SearchProviderKind" ADD VALUE IF NOT EXISTS 'ACTOR_RUN';
ALTER TYPE "ResearchJobStatus" ADD VALUE IF NOT EXISTS 'WRITING';
ALTER TYPE "ResearchJobStatus" ADD VALUE IF NOT EXISTS 'COMPLETED_PARTIAL';
