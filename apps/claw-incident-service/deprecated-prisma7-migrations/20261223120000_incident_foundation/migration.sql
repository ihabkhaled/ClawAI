-- First migration of claw_incident (plan: docs/implementation/wolverine-b4-incident-service-plan.md, section 2).
-- No row is seeded: a missing incident_config row means OFF, and the settings seeder inserts its own defaults.

CREATE TYPE "InstallationKeyStatus" AS ENUM ('ACTIVE', 'ROTATED', 'REVOKED');
CREATE TYPE "IncidentEventType" AS ENUM ('TOOL_CALL', 'MODEL_CALL', 'RUN', 'EXTENSION', 'RECOVERY');
CREATE TYPE "IncidentOutcome" AS ENUM ('SUCCESS', 'FAILURE', 'CANCELLED', 'TIMEOUT');
CREATE TYPE "IncidentOsFamily" AS ENUM ('WINDOWS', 'MACOS', 'LINUX', 'OTHER');
CREATE TYPE "IncidentTrustStatus" AS ENUM ('VALIDATED', 'QUARANTINED');
CREATE TYPE "IncidentQuarantineReason" AS ENUM ('SECRET_DETECTED', 'ENCODED_BLOB', 'CODE_OR_PROMPT_CONTENT', 'ACTION_REQUEST', 'HIDDEN_CONTENT', 'SANITIZER_FAILED', 'UNCORROBORATED');
CREATE TYPE "IncidentState" AS ENUM ('RECEIVED', 'VALIDATED', 'QUARANTINED', 'GROUPED');
CREATE TYPE "IncidentSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TABLE "installation_keys" (
    "id" TEXT NOT NULL,
    "user_id" VARCHAR(64) NOT NULL,
    "installation_id" UUID NOT NULL,
    "public_key" VARCHAR(64) NOT NULL,
    "status" "InstallationKeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "grace_ends_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "rotated_from_id" TEXT,

    CONSTRAINT "installation_keys_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "incidents" (
    "id" TEXT NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "component" VARCHAR(128) NOT NULL,
    "version" VARCHAR(64) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,
    "state" "IncidentState" NOT NULL DEFAULT 'GROUPED',
    "severity" "IncidentSeverity" NOT NULL DEFAULT 'LOW',
    "affected_versions" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "incident_events" (
    "event_id" UUID NOT NULL,
    "user_id" VARCHAR(64) NOT NULL,
    "installation_id" UUID NOT NULL,
    "key_id" VARCHAR(64) NOT NULL,
    "schema_version" INTEGER NOT NULL,
    "event_type" "IncidentEventType" NOT NULL,
    "observed_at" TIMESTAMP(3) NOT NULL,
    "sequence" INTEGER NOT NULL,
    "session_id" VARCHAR(64),
    "run_id" VARCHAR(64),
    "step_id" VARCHAR(64),
    "tool_call_id" VARCHAR(64),
    "trace_id" VARCHAR(32),
    "span_id" VARCHAR(16),
    "extension_version" VARCHAR(64) NOT NULL,
    "backend_version" VARCHAR(64),
    "os_family" "IncidentOsFamily" NOT NULL,
    "provider_id" VARCHAR(64),
    "model_id" VARCHAR(128),
    "tool_name" VARCHAR(128),
    "tool_version" VARCHAR(64),
    "operation_class" VARCHAR(32),
    "error_code" VARCHAR(64),
    "stack_fingerprint" VARCHAR(64),
    "sanitized_message" VARCHAR(4000),
    "log_tail" VARCHAR(8000),
    "severity_hint" "IncidentSeverity",
    "attempt" INTEGER NOT NULL,
    "elapsed_bucket" VARCHAR(32),
    "outcome" "IncidentOutcome" NOT NULL,
    "retryable" BOOLEAN NOT NULL,
    "recovery_result" VARCHAR(32),
    "evidence_ref" VARCHAR(64),
    "consent_category" VARCHAR(32) NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "batch_hash" VARCHAR(64) NOT NULL,
    "mismatch_count" INTEGER NOT NULL DEFAULT 0,
    "sanitizer_flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "policy_version" INTEGER NOT NULL,
    "trust_status" "IncidentTrustStatus" NOT NULL,
    "quarantine_reason" "IncidentQuarantineReason",
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "grouped_at" TIMESTAMP(3),
    "incident_id" TEXT,

    CONSTRAINT "incident_events_pkey" PRIMARY KEY ("event_id")
);

CREATE TABLE "incident_counters" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "fingerprint" VARCHAR(64) NOT NULL,
    "outcome" "IncidentOutcome" NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "incident_counters_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "incident_config" (
    "key" VARCHAR(64) NOT NULL,
    "value" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by" VARCHAR(64),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_config_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "incident_audit" (
    "id" TEXT NOT NULL,
    "actor_id" VARCHAR(64),
    "action" VARCHAR(64) NOT NULL,
    "target" VARCHAR(128) NOT NULL,
    "before" TEXT,
    "after" TEXT,
    "reason" VARCHAR(500),
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incident_audit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tunable_settings" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "value" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "default_hash" VARCHAR(64),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" TEXT,

    CONSTRAINT "tunable_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tunable_setting_history" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(128) NOT NULL,
    "action" VARCHAR(16) NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "version" INTEGER NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "actor_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tunable_setting_history_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "installation_keys_public_key_key" ON "installation_keys"("public_key");
CREATE UNIQUE INDEX "installation_keys_rotated_from_id_key" ON "installation_keys"("rotated_from_id");
CREATE INDEX "installation_keys_user_id_status_idx" ON "installation_keys"("user_id", "status");
CREATE INDEX "installation_keys_user_id_installation_id_idx" ON "installation_keys"("user_id", "installation_id");

CREATE UNIQUE INDEX "incidents_fingerprint_component_version_key" ON "incidents"("fingerprint", "component", "version");
CREATE INDEX "incidents_state_last_seen_at_idx" ON "incidents"("state", "last_seen_at");
CREATE INDEX "incidents_last_seen_at_idx" ON "incidents"("last_seen_at");

CREATE INDEX "incident_events_user_id_received_at_idx" ON "incident_events"("user_id", "received_at");
CREATE INDEX "incident_events_trust_status_received_at_idx" ON "incident_events"("trust_status", "received_at");
CREATE INDEX "incident_events_grouped_at_received_at_idx" ON "incident_events"("grouped_at", "received_at");
CREATE INDEX "incident_events_expires_at_idx" ON "incident_events"("expires_at");
CREATE INDEX "incident_events_incident_id_idx" ON "incident_events"("incident_id");

CREATE UNIQUE INDEX "incident_counters_day_fingerprint_outcome_key" ON "incident_counters"("day", "fingerprint", "outcome");

CREATE INDEX "incident_audit_at_idx" ON "incident_audit"("at");
CREATE INDEX "incident_audit_actor_id_idx" ON "incident_audit"("actor_id");
CREATE INDEX "incident_audit_action_at_idx" ON "incident_audit"("action", "at");

CREATE UNIQUE INDEX "tunable_settings_key_key" ON "tunable_settings"("key");
CREATE INDEX "tunable_setting_history_key_created_at_idx" ON "tunable_setting_history"("key", "created_at");
CREATE INDEX "tunable_setting_history_actor_user_id_idx" ON "tunable_setting_history"("actor_user_id");

ALTER TABLE "installation_keys" ADD CONSTRAINT "installation_keys_rotated_from_id_fkey" FOREIGN KEY ("rotated_from_id") REFERENCES "installation_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "incident_events" ADD CONSTRAINT "incident_events_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The audit trail is append-only at the database (threat K04). The one allowed change is clearing actor_id on
-- account erasure; every other column must stay exactly as it was written.
CREATE FUNCTION incident_audit_append_only() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW."actor_id" IS NULL
           AND NEW."id" = OLD."id"
           AND NEW."action" = OLD."action"
           AND NEW."target" = OLD."target"
           AND NEW."at" = OLD."at"
           AND NEW."before" IS NOT DISTINCT FROM OLD."before"
           AND NEW."after" IS NOT DISTINCT FROM OLD."after"
           AND NEW."reason" IS NOT DISTINCT FROM OLD."reason" THEN
            RETURN NEW;
        END IF;
    END IF;
    RAISE EXCEPTION 'incident_audit is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "incident_audit_append_only_row" BEFORE UPDATE OR DELETE ON "incident_audit"
    FOR EACH ROW EXECUTE FUNCTION incident_audit_append_only();
CREATE TRIGGER "incident_audit_append_only_truncate" BEFORE TRUNCATE ON "incident_audit"
    FOR EACH STATEMENT EXECUTE FUNCTION incident_audit_append_only();
