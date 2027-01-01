-- Admin switch for the platform-content module. Additive, non-destructive, default ON.
ALTER TABLE "research_governance_config" ADD COLUMN "platformContentEnabled" BOOLEAN NOT NULL DEFAULT true;
