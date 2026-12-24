-- Fix requests (REQ-HEAL-001, ADR-229). Adds one table; no existing row changes. The service's switches stay OFF.
CREATE TYPE "FixRequestState" AS ENUM ('PROPOSED', 'CLAIMED', 'PREPARED', 'REVIEWED', 'REJECTED', 'FAILED');

CREATE TABLE "fix_requests" (
    "id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "state" "FixRequestState" NOT NULL DEFAULT 'PROPOSED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runner_id" VARCHAR(64),
    "claim_token_hash" VARCHAR(64),
    "claim_expires_at" TIMESTAMP(3),
    "summary" VARCHAR(4000),
    "summary_flagged" BOOLEAN NOT NULL DEFAULT false,
    "changed_files" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fix_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fix_requests_incident_id_key" ON "fix_requests"("incident_id");
CREATE INDEX "fix_requests_state_created_at_idx" ON "fix_requests"("state", "created_at");
-- One request at a time, enforced by the database: two runners claiming at once cannot both win.
CREATE UNIQUE INDEX "fix_requests_one_claimed_idx" ON "fix_requests"("state") WHERE "state" = 'CLAIMED';

ALTER TABLE "fix_requests" ADD CONSTRAINT "fix_requests_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The daily money cap of repair attempts.
CREATE TABLE "fix_spend" (
    "day" VARCHAR(10) NOT NULL,
    "reserved_cents" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "fix_spend_pkey" PRIMARY KEY ("day")
);
