-- What an admin recorded about a refund the gateway never answered. One row per refund.
CREATE TABLE "refund_resolutions" (
    "id" TEXT NOT NULL,
    "refund_id" TEXT NOT NULL,
    "resolved_by_user_id" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "provider_reference" TEXT,
    "note" VARCHAR(500) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "refund_resolutions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "refund_resolutions_refund_id_key" ON "refund_resolutions"("refund_id");

ALTER TABLE "refund_resolutions" ADD CONSTRAINT "refund_resolutions_refund_id_fkey"
    FOREIGN KEY ("refund_id") REFERENCES "refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
