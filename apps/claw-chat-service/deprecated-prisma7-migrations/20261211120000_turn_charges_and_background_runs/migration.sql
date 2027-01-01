-- Two restart records (ADR-286). Additive: two new tables, nothing existing changes.

-- What each routed turn has already been billed, so a redelivery does not bill it again.
CREATE TABLE "chat_turn_charges" (
    "turn_key" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_turn_charges_pkey" PRIMARY KEY ("turn_key", "slot")
);

CREATE INDEX "chat_turn_charges_created_at_idx" ON "chat_turn_charges"("created_at");

-- The lab and Compare runs in progress. A row whose heartbeat stops belongs to a dead process.
CREATE TABLE "chat_background_runs" (
    "id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "heartbeat_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_background_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "chat_background_runs_heartbeat_at_idx" ON "chat_background_runs"("heartbeat_at");

ALTER TABLE "chat_background_runs" ADD CONSTRAINT "chat_background_runs_thread_id_fkey"
    FOREIGN KEY ("thread_id") REFERENCES "chat_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
