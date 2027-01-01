-- ADR-307, ADR-308, ADR-309: the database shape of Deep research jobs, provider templates and the source catalogue.
-- Additive only: new types, tables, nullable or defaulted columns. No existing provider, job or source row is rewritten,
-- and a service version that does not know the new columns keeps working. Nothing is seeded here.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- One transaction: a failure half-way leaves the database as it was, and the migration can simply run again.
BEGIN;

-- CreateEnum
CREATE TYPE "SearchProviderPurpose" AS ENUM ('SEARCH', 'PLATFORM_READ');

-- CreateEnum
CREATE TYPE "ResearchJobOrigin" AS ENUM ('PAGE', 'CHAT');

-- CreateEnum
CREATE TYPE "ResearchJobSize" AS ENUM ('STANDARD', 'LARGE');

-- CreateEnum
CREATE TYPE "ResearchJobBilling" AS ENUM ('INCLUDED', 'PAID', 'EXEMPT');

-- CreateEnum
CREATE TYPE "ResearchSourceType" AS ENUM ('NEWS', 'AGENCY', 'FORUM', 'BLOG', 'SOCIAL', 'VIDEO', 'ACADEMIC', 'OFFICIAL', 'REFERENCE', 'OTHER');

-- CreateEnum
CREATE TYPE "ResearchReadRoute" AS ENUM ('LIVE', 'FEED', 'API', 'VENDOR', 'ARCHIVE', 'SNIPPET');

-- CreateEnum
CREATE TYPE "ResearchOwnershipLabel" AS ENUM ('STATE', 'MAINSTREAM', 'INDEPENDENT', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ResearchProbeVerdict" AS ENUM ('READ_LIVE', 'READ_FEED', 'READ_API', 'READ_VENDOR', 'METADATA_ONLY', 'ARCHIVED', 'SNIPPET_ONLY', 'BLOCKED', 'DEAD');

-- AlterTable
ALTER TABLE "search_providers" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "costMicroUsdPerCall" INTEGER,
ADD COLUMN     "creditExhaustedAt" TIMESTAMP(3),
ADD COLUMN     "deepResearchOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "purpose" "SearchProviderPurpose" NOT NULL DEFAULT 'SEARCH',
ADD COLUMN     "templateId" TEXT,
ADD COLUMN     "vendor" TEXT;

-- AlterTable
ALTER TABLE "research_jobs" ADD COLUMN     "billing" "ResearchJobBilling" NOT NULL DEFAULT 'INCLUDED',
ADD COLUMN     "chatAssistantMessageId" TEXT,
ADD COLUMN     "chatUserMessageId" TEXT,
ADD COLUMN     "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "focus" TEXT,
ADD COLUMN     "language" TEXT,
ADD COLUMN     "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "linksSeen" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "notesWritten" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "origin" "ResearchJobOrigin" NOT NULL DEFAULT 'PAGE',
ADD COLUMN     "pagesAttempted" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pagesBlocked" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pagesReplaced" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "priceMicroUsd" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "reportMarkdown" TEXT,
ADD COLUMN     "reportModel" TEXT,
ADD COLUMN     "reportProvider" TEXT,
ADD COLUMN     "reportRequestedAt" TIMESTAMP(3),
ADD COLUMN     "reportWordCount" INTEGER,
ADD COLUMN     "requestKey" TEXT,
ADD COLUMN     "researchPlan" JSONB,
ADD COLUMN     "searchesAnswered" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "settledAt" TIMESTAMP(3),
ADD COLUMN     "size" "ResearchJobSize" NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "stage" TEXT,
ADD COLUMN     "title" TEXT,
ADD COLUMN     "vendorCostMicroUsd" BIGINT NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "research_job_sources" ADD COLUMN     "citationIndex" INTEGER,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "failureCode" TEXT,
ADD COLUMN     "language" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "ownershipLabel" "ResearchOwnershipLabel" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "ownershipSource" TEXT,
ADD COLUMN     "rankPage" INTEGER,
ADD COLUMN     "rankPosition" INTEGER,
ADD COLUMN     "readRoute" "ResearchReadRoute" NOT NULL DEFAULT 'SNIPPET',
ADD COLUMN     "sourceType" "ResearchSourceType" NOT NULL DEFAULT 'OTHER';

-- CreateTable
CREATE TABLE "search_provider_templates" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "vendor" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "kind" "SearchProviderKind" NOT NULL,
    "purpose" "SearchProviderPurpose" NOT NULL DEFAULT 'SEARCH',
    "baseUrl" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "platform" TEXT,
    "deepResearchOnly" BOOLEAN NOT NULL DEFAULT false,
    "costMicroUsdPerCall" INTEGER,
    "timeoutMs" INTEGER NOT NULL DEFAULT 15000,
    "defaultPriority" INTEGER NOT NULL DEFAULT 100,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "search_provider_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_catalog_sources" (
    "id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "homeUrl" TEXT NOT NULL,
    "sourceType" "ResearchSourceType" NOT NULL DEFAULT 'OTHER',
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ownershipLabel" "ResearchOwnershipLabel" NOT NULL DEFAULT 'UNKNOWN',
    "ownershipSource" TEXT,
    "feedUrl" TEXT,
    "readRoute" "ResearchReadRoute",
    "lastVerdict" "ResearchProbeVerdict",
    "lastProbedAt" TIMESTAMP(3),
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_catalog_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_catalog_probes" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "vantage" TEXT NOT NULL,
    "verdict" "ResearchProbeVerdict" NOT NULL,
    "httpStatus" INTEGER,
    "textChars" INTEGER,
    "latencyMs" INTEGER,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_catalog_probes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "search_provider_templates_slug_key" ON "search_provider_templates"("slug");

-- CreateIndex
CREATE INDEX "search_provider_templates_vendor_idx" ON "search_provider_templates"("vendor");

-- CreateIndex
CREATE UNIQUE INDEX "research_catalog_sources_domain_key" ON "research_catalog_sources"("domain");

-- CreateIndex
CREATE INDEX "research_catalog_sources_sourceType_enabled_idx" ON "research_catalog_sources"("sourceType", "enabled");

-- CreateIndex
CREATE INDEX "research_catalog_sources_lastVerdict_idx" ON "research_catalog_sources"("lastVerdict");

-- CreateIndex
CREATE INDEX "research_catalog_probes_sourceId_createdAt_idx" ON "research_catalog_probes"("sourceId", "createdAt");

-- CreateIndex
CREATE INDEX "research_catalog_probes_runId_idx" ON "research_catalog_probes"("runId");

-- CreateIndex
CREATE INDEX "search_providers_purpose_enabled_idx" ON "search_providers"("purpose", "enabled");

-- CreateIndex
CREATE INDEX "search_providers_vendor_idx" ON "search_providers"("vendor");

-- CreateIndex
CREATE UNIQUE INDEX "research_jobs_requestKey_key" ON "research_jobs"("requestKey");

-- CreateIndex
CREATE INDEX "research_jobs_userId_deletedAt_createdAt_idx" ON "research_jobs"("userId", "deletedAt", "createdAt");

-- CreateIndex
CREATE INDEX "research_jobs_status_reportRequestedAt_idx" ON "research_jobs"("status", "reportRequestedAt");

-- CreateIndex
CREATE INDEX "research_job_sources_jobId_fetched_idx" ON "research_job_sources"("jobId", "fetched");

-- AddForeignKey
ALTER TABLE "search_providers" ADD CONSTRAINT "search_providers_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "search_provider_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_catalog_probes" ADD CONSTRAINT "research_catalog_probes_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "research_catalog_sources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kept by the database, so the application can never store a document that disagrees with the job.
ALTER TABLE "research_jobs" ADD COLUMN "searchDocument" tsvector GENERATED ALWAYS AS (
    to_tsvector('simple', coalesce("title", '') || ' ' || "topic" || ' ' || coalesce("focus", ''))
) STORED;

-- Search of the jobs table: whole words by the stored document, typos and parts of words by trigrams.
CREATE INDEX "research_jobs_search_document_idx" ON "research_jobs" USING GIN ("searchDocument");
CREATE INDEX "research_jobs_topic_trgm_idx" ON "research_jobs" USING GIN ("topic" gin_trgm_ops);
CREATE INDEX "research_jobs_title_trgm_idx" ON "research_jobs" USING GIN ("title" gin_trgm_ops);

COMMIT;
