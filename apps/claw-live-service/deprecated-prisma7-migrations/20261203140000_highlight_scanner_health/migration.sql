-- The upload scanner's health, as the isolated worker sees it (ADR-259 amendment). One row, rewritten every minute.
-- The CHECK keeps the worker's restricted role, which may insert, from adding any other row. Additive.
CREATE TABLE "highlight_scanner_health" (
    "id" TEXT NOT NULL,
    "reachable" BOOLEAN NOT NULL,
    "signature_version" INTEGER,
    "signature_built_at" TIMESTAMP(3),
    "checked_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_scanner_health_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "highlight_scanner_health_one_row" CHECK ("id" = 'highlight-clamav')
);
