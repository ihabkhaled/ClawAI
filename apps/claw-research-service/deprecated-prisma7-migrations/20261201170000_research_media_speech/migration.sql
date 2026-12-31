-- ADR-251: speech to text for media the user links. Additive only.
ALTER TABLE "research_governance_config" ADD COLUMN "mediaTranscriptionEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "research_plan_limits" ADD COLUMN "monthlyMediaMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "research_cost_entries" ADD COLUMN "mediaSeconds" INTEGER NOT NULL DEFAULT 0;

-- Existing seeded plan rows get the same starting minutes a fresh install seeds.
-- The column is new, so no admin edit can be overwritten. Free stays at 0.
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 10 WHERE "planSlug" = 'starter';
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 30 WHERE "planSlug" = 'plus';
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 60 WHERE "planSlug" = 'pro';
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 90 WHERE "planSlug" = 'team';
UPDATE "research_plan_limits" SET "monthlyMediaMinutes" = 120 WHERE "planSlug" = 'scale';

CREATE TABLE "research_media_transcriptions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "heldSeconds" INTEGER NOT NULL DEFAULT 0,
    "heldMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "billedSeconds" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "costKnown" BOOLEAN NOT NULL DEFAULT true,
    "result" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "research_media_transcriptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "research_media_transcriptions_userId_startedAt_idx" ON "research_media_transcriptions"("userId", "startedAt");
CREATE INDEX "research_media_transcriptions_startedAt_idx" ON "research_media_transcriptions"("startedAt");
CREATE INDEX "research_media_transcriptions_status_startedAt_idx" ON "research_media_transcriptions"("status", "startedAt");
