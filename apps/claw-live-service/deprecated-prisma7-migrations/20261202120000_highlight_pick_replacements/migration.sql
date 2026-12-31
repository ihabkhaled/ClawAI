-- Highlight Studio judge fallback (ADR-255). Adds only one table: a picked model that could not
-- answer is replaced for the rest of the job, and each replacement is recorded here (the model that
-- failed, the model that took over, a code for why, where the candidate came from). No existing
-- row is read or rewritten. The highlight worker role gets no grant on it: only the API role
-- (the model gateway) writes and reads it, like highlight_model_calls.

-- CreateTable
CREATE TABLE "highlight_pick_replacements" (
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "supports_vision" BOOLEAN NOT NULL DEFAULT false,
    "replaced_provider" TEXT NOT NULL,
    "replaced_model" TEXT NOT NULL,
    "reason_code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "highlight_pick_replacements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "highlight_pick_replacements_job_id_idx" ON "highlight_pick_replacements"("job_id");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_pick_replacements_job_id_position_sequence_key" ON "highlight_pick_replacements"("job_id", "position", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "highlight_pick_replacements_job_id_provider_model_key" ON "highlight_pick_replacements"("job_id", "provider", "model");

-- AddForeignKey
ALTER TABLE "highlight_pick_replacements" ADD CONSTRAINT "highlight_pick_replacements_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "highlight_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checks Prisma cannot express: at most two replacements per pick, never a replacement of nothing.
ALTER TABLE "highlight_pick_replacements" ADD CONSTRAINT "highlight_pick_replacements_sequence_check" CHECK ("sequence" BETWEEN 1 AND 2);
