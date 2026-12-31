-- Consent recorded before a Deep research job sends flagged text to outside services. Additive: an older image
-- never reads it. No text is stored, and no foreign key: the record outlives its job.
CREATE TABLE "research_disclosure_consents" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "recipientCategories" TEXT[],
    "categories" TEXT[],
    "purpose" TEXT NOT NULL,
    "disclosureVersion" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "research_disclosure_consents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "research_disclosure_consents_jobId_userId_idx" ON "research_disclosure_consents"("jobId", "userId");
