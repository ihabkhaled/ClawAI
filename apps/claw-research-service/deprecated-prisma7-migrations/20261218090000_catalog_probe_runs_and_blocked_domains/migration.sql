-- ADR-307: the catalogue-wide probe run (progress, nightly) and the admin block list of domains no reader may read.
-- Additive only: new types and tables. No existing row is rewritten and a service version that does not know them
-- keeps working. Nothing is seeded here.
BEGIN;

-- CreateEnum
CREATE TYPE "ResearchCatalogProbeRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "ResearchCatalogProbeRunKind" AS ENUM ('MANUAL', 'NIGHTLY');

-- CreateTable
CREATE TABLE "research_catalog_probe_runs" (
    "id" TEXT NOT NULL,
    "kind" "ResearchCatalogProbeRunKind" NOT NULL DEFAULT 'MANUAL',
    "status" "ResearchCatalogProbeRunStatus" NOT NULL DEFAULT 'QUEUED',
    "dayKey" TEXT,
    "scopeCountry" TEXT,
    "scopeType" "ResearchSourceType",
    "total" INTEGER NOT NULL,
    "done" INTEGER NOT NULL DEFAULT 0,
    "readable" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "requestedBy" TEXT,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_catalog_probe_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_blocked_domains" (
    "id" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_blocked_domains_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "research_catalog_probe_runs_dayKey_key" ON "research_catalog_probe_runs"("dayKey");

-- CreateIndex
CREATE INDEX "research_catalog_probe_runs_status_createdAt_idx" ON "research_catalog_probe_runs"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "research_blocked_domains_domain_key" ON "research_blocked_domains"("domain");

COMMIT;
