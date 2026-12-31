-- Research governance (plan B8): depth caps and budgets per plan, and the cost ledger.
-- Additive only: two new enums and three new tables. Rows are seeded by the
-- service at boot (create-if-missing), never by this migration.

-- CreateEnum
CREATE TYPE "ResearchCostOrigin" AS ENUM ('RUN', 'DIRECT');

-- CreateEnum
CREATE TYPE "ResearchCostStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "research_governance_config" (
    "id" TEXT NOT NULL,
    "level5Enabled" BOOLEAN NOT NULL DEFAULT false,
    "fallbackMaxDepth" INTEGER NOT NULL DEFAULT 3,
    "levelBudgets" JSONB,
    "unitCosts" JSONB,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_governance_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_plan_limits" (
    "planSlug" TEXT NOT NULL,
    "maxDepth" INTEGER NOT NULL,
    "monthlyDeepRuns" INTEGER NOT NULL DEFAULT 0,
    "monthlyBudgetMicroUsd" BIGINT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "research_plan_limits_pkey" PRIMARY KEY ("planSlug")
);

-- CreateTable
CREATE TABLE "research_cost_entries" (
    "id" TEXT NOT NULL,
    "ledgerKey" TEXT NOT NULL,
    "origin" "ResearchCostOrigin" NOT NULL,
    "status" "ResearchCostStatus" NOT NULL DEFAULT 'RUNNING',
    "userId" TEXT NOT NULL,
    "runId" TEXT,
    "threadId" TEXT,
    "jobRef" TEXT,
    "planSlug" TEXT,
    "requestedDepth" INTEGER,
    "effectiveDepth" INTEGER,
    "deep" BOOLEAN NOT NULL DEFAULT false,
    "searchCalls" INTEGER NOT NULL DEFAULT 0,
    "platformCalls" INTEGER NOT NULL DEFAULT 0,
    "pageFetches" INTEGER NOT NULL DEFAULT 0,
    "pageExtracts" INTEGER NOT NULL DEFAULT 0,
    "costMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "heldMicroUsd" BIGINT NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "research_cost_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "research_cost_entries_ledgerKey_key" ON "research_cost_entries"("ledgerKey");

-- CreateIndex
CREATE INDEX "research_cost_entries_userId_startedAt_idx" ON "research_cost_entries"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "research_cost_entries_threadId_startedAt_idx" ON "research_cost_entries"("threadId", "startedAt");

-- CreateIndex
CREATE INDEX "research_cost_entries_startedAt_idx" ON "research_cost_entries"("startedAt");
