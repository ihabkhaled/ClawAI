-- ADR-302: the paid fetch service for YouTube links our own server is refused on. Additive only: two new
-- tables, no data. A missing config row means the defaults (off), so nothing is inserted here. The
-- highlight worker role gets NO grant on either table: only the API role reads the sealed token.

-- CreateTable
CREATE TABLE "highlight_source_fetch_config" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "api_token_cipher" TEXT,
    "quality" INTEGER NOT NULL DEFAULT 720,
    "max_attempts_per_job" INTEGER NOT NULL DEFAULT 2,
    "max_calls_per_day" INTEGER NOT NULL DEFAULT 300,
    "request_timeout_seconds" INTEGER NOT NULL DEFAULT 120,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_source_fetch_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "highlight_source_fetch_days" (
    "day" TEXT NOT NULL,
    "facts_calls" INTEGER NOT NULL DEFAULT 0,
    "link_calls" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "highlight_source_fetch_days_pkey" PRIMARY KEY ("day")
);

-- The bounds of the admin settings, kept in the database too (the same numbers as the service's constants).
ALTER TABLE "highlight_source_fetch_config" ADD CONSTRAINT "highlight_source_fetch_config_quality_check" CHECK ("quality" IN (360, 480, 720, 1080));
ALTER TABLE "highlight_source_fetch_config" ADD CONSTRAINT "highlight_source_fetch_config_attempts_check" CHECK ("max_attempts_per_job" BETWEEN 1 AND 5);
ALTER TABLE "highlight_source_fetch_config" ADD CONSTRAINT "highlight_source_fetch_config_calls_check" CHECK ("max_calls_per_day" BETWEEN 0 AND 100000);
ALTER TABLE "highlight_source_fetch_config" ADD CONSTRAINT "highlight_source_fetch_config_timeout_check" CHECK ("request_timeout_seconds" BETWEEN 30 AND 300);
ALTER TABLE "highlight_source_fetch_days" ADD CONSTRAINT "highlight_source_fetch_days_day_check" CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
ALTER TABLE "highlight_source_fetch_days" ADD CONSTRAINT "highlight_source_fetch_days_calls_check" CHECK ("facts_calls" >= 0 AND "link_calls" >= 0);
