-- Public research kept for a later equal job (research.deepReuse.enabled, off by default). Additive.
-- No owner, job, topic or text column, on purpose.
CREATE TABLE "research_public_artifacts" (
    "id" TEXT NOT NULL,
    "match_key" TEXT NOT NULL,
    "sources" JSONB NOT NULL,
    "collected_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_public_artifacts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "research_public_artifacts_match_key_key" ON "research_public_artifacts"("match_key");

CREATE INDEX "research_public_artifacts_collected_at_idx" ON "research_public_artifacts"("collected_at");
