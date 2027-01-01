-- One private live link per Deep research job. Additive: released images never read the table.
CREATE TABLE "research_job_shares" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_job_shares_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "research_job_shares_jobId_key" ON "research_job_shares"("jobId");
CREATE UNIQUE INDEX "research_job_shares_tokenHash_key" ON "research_job_shares"("tokenHash");

ALTER TABLE "research_job_shares" ADD CONSTRAINT "research_job_shares_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Jobs whose link an administrator took down.
CREATE TABLE "research_job_share_blocks" (
    "jobId" TEXT NOT NULL,
    "blockedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_job_share_blocks_pkey" PRIMARY KEY ("jobId")
);

ALTER TABLE "research_job_share_blocks" ADD CONSTRAINT "research_job_share_blocks_jobId_fkey"
    FOREIGN KEY ("jobId") REFERENCES "research_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
