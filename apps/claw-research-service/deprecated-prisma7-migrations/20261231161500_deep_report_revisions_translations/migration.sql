-- Owner edits of a finished Deep research report, saved translations of it, and what those translations cost the
-- platform. Additive: an older image never reads these tables. The spend table holds no report text and no foreign
-- key, so removing a report never gives the day's limit back.
CREATE TYPE "ResearchTranslationStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

CREATE TABLE "research_report_revisions" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "markdown" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "research_report_revisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "research_report_translations" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "locale" TEXT NOT NULL,
    "status" "ResearchTranslationStatus" NOT NULL DEFAULT 'PENDING',
    "markdown" TEXT,
    "spendId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "research_report_translations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "research_translation_spend" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "heldMicroUsd" BIGINT NOT NULL,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),
    CONSTRAINT "research_translation_spend_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "research_report_revisions_jobId_revision_key" ON "research_report_revisions"("jobId", "revision");
CREATE UNIQUE INDEX "research_report_translations_jobId_revision_locale_key" ON "research_report_translations"("jobId", "revision", "locale");
CREATE INDEX "research_translation_spend_createdAt_idx" ON "research_translation_spend"("createdAt");
CREATE INDEX "research_translation_spend_userId_createdAt_idx" ON "research_translation_spend"("userId", "createdAt");

ALTER TABLE "research_report_revisions" ADD CONSTRAINT "research_report_revisions_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "research_report_translations" ADD CONSTRAINT "research_report_translations_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
