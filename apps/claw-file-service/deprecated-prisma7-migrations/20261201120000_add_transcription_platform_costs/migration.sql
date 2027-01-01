-- Additive: a new, empty table. Speech-to-text calls the platform paid for that no user was charged.
CREATE TABLE "transcription_platform_costs" (
    "id" TEXT NOT NULL,
    "surface" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cost_micro_usd" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcription_platform_costs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "transcription_platform_costs_created_at_idx" ON "transcription_platform_costs"("created_at");
