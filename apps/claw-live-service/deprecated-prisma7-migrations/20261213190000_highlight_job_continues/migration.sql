-- ADR-270 amendment: one row per continue of a failed job, counted against the user's daily job
-- limit. Additive only, no data. The highlight worker role gets NO grant: only the API role writes
-- and reads it.

-- CreateTable
CREATE TABLE "highlight_job_continues" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_job_continues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "highlight_job_continues_user_id_created_at_idx" ON "highlight_job_continues"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "highlight_job_continues_created_at_idx" ON "highlight_job_continues"("created_at");
