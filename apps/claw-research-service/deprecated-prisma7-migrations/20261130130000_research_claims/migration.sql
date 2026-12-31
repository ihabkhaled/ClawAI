-- Research validation (engine B5, ADR-243): source scores on research_sources and
-- the claim graph. Additive only: three nullable columns and two new tables.

-- AlterTable
ALTER TABLE "research_sources" ADD COLUMN "sourceClass" TEXT;
ALTER TABLE "research_sources" ADD COLUMN "credibilityScore" DOUBLE PRECISION;
ALTER TABLE "research_sources" ADD COLUMN "syndicationCluster" TEXT;

-- CreateTable
CREATE TABLE "research_claims" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "threadId" TEXT,
    "claimKey" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "supportCount" INTEGER NOT NULL DEFAULT 0,
    "contradictCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_claim_evidence" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "quoteVerified" BOOLEAN NOT NULL DEFAULT false,
    "timestampSec" INTEGER,

    CONSTRAINT "research_claim_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "research_claims_runId_idx" ON "research_claims"("runId");

-- CreateIndex
CREATE INDEX "research_claims_createdAt_idx" ON "research_claims"("createdAt");

-- CreateIndex
CREATE INDEX "research_claim_evidence_claimId_idx" ON "research_claim_evidence"("claimId");

-- AddForeignKey
ALTER TABLE "research_claims" ADD CONSTRAINT "research_claims_runId_fkey" FOREIGN KEY ("runId") REFERENCES "research_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_claim_evidence" ADD CONSTRAINT "research_claim_evidence_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "research_claims"("id") ON DELETE CASCADE ON UPDATE CASCADE;
