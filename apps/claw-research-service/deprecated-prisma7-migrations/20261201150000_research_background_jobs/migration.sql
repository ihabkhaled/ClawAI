-- Background ("deep") research jobs (ADR-253). Additive only. Everything starts OFF:
-- no config row means disabled, and no plan row means no jobs.

CREATE TYPE "ResearchJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED');

CREATE TABLE "research_job_configs" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "maxConcurrentJobs" INTEGER NOT NULL DEFAULT 1,
    "maxQueuedJobs" INTEGER NOT NULL DEFAULT 10,
    "maxActiveJobsPerUser" INTEGER NOT NULL DEFAULT 1,
    "platformJobsPerDay" INTEGER NOT NULL DEFAULT 10,
    "platformMonthlyBudgetMicroUsd" BIGINT,
    "maxQueriesPerJob" INTEGER NOT NULL DEFAULT 300,
    "maxPagesPerJob" INTEGER NOT NULL DEFAULT 100,
    "maxMinutesPerJob" INTEGER NOT NULL DEFAULT 60,
    "searchIntervalMs" INTEGER NOT NULL DEFAULT 2000,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_job_configs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "research_job_plan_limits" (
    "planSlug" TEXT NOT NULL,
    "monthlyJobs" INTEGER NOT NULL DEFAULT 0,
    "maxQueries" INTEGER NOT NULL DEFAULT 100,
    "maxPages" INTEGER NOT NULL DEFAULT 40,
    "maxMinutes" INTEGER NOT NULL DEFAULT 30,
    "maxCostMicroUsd" BIGINT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_job_plan_limits_pkey" PRIMARY KEY ("planSlug")
);

CREATE TABLE "research_jobs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "threadId" TEXT,
    "topic" TEXT NOT NULL,
    "questions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "ResearchJobStatus" NOT NULL DEFAULT 'QUEUED',
    "stopReason" TEXT,
    "planSlug" TEXT,
    "maxQueries" INTEGER NOT NULL,
    "maxPages" INTEGER NOT NULL,
    "maxMinutes" INTEGER NOT NULL,
    "maxCostMicroUsd" BIGINT,
    "reservedMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "queriesUsed" INTEGER NOT NULL DEFAULT 0,
    "pagesUsed" INTEGER NOT NULL DEFAULT 0,
    "pagesRead" INTEGER NOT NULL DEFAULT 0,
    "sourcesFound" INTEGER NOT NULL DEFAULT 0,
    "failedQueries" INTEGER NOT NULL DEFAULT 0,
    "slices" INTEGER NOT NULL DEFAULT 0,
    "searchCalls" INTEGER NOT NULL DEFAULT 0,
    "pageFetches" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "activeMs" INTEGER NOT NULL DEFAULT 0,
    "planState" JSONB NOT NULL,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "leaseToken" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "nextRunAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "resumeCount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "research_job_sources" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "canonicalKey" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "title" TEXT,
    "snippet" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "fetchTried" BOOLEAN NOT NULL DEFAULT false,
    "fetched" BOOLEAN NOT NULL DEFAULT false,
    "contentHash" TEXT,
    "providerKind" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_job_sources_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "research_jobs_runId_key" ON "research_jobs"("runId");
CREATE INDEX "research_jobs_status_nextRunAt_idx" ON "research_jobs"("status", "nextRunAt");
CREATE INDEX "research_jobs_userId_createdAt_idx" ON "research_jobs"("userId", "createdAt");
CREATE INDEX "research_jobs_createdAt_idx" ON "research_jobs"("createdAt");
CREATE UNIQUE INDEX "research_job_sources_jobId_canonicalKey_key" ON "research_job_sources"("jobId", "canonicalKey");

ALTER TABLE "research_job_sources" ADD CONSTRAINT "research_job_sources_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
