/** Contract v1 (docs/implementation/self-healing-coding-agent-plan.md, section 7). */
// invariant(wire): the version of the published event contract
export const INCIDENT_SCHEMA_VERSION = 1;

/** Bumped when the sanitizer rules change; stored on every event so old rows can be told apart. */
// invariant(wire): names the sanitizer rule set that cleaned a stored row
export const INCIDENT_POLICY_VERSION = 1;

// invariant(security): the most bytes a batch body may hold; `incident.maxBodyBytes` can only lower it
export const INCIDENT_BODY_CEILING_BYTES = 262_144;
// invariant(security): the most events in a batch; `incident.maxEventsPerBatch` can only lower it
export const INCIDENT_BATCH_CEILING = 50;
// invariant(security): the deepest JSON nesting accepted, checked before the schema runs
export const INCIDENT_JSON_MAX_DEPTH = 6;
// invariant(security): JSON bodies of every other route; the largest is a full enrolment list
export const INCIDENT_FORM_BODY_BYTES = 65_536;

// invariant(db-column): size of incident_events.sanitized_message
export const INCIDENT_MESSAGE_MAX_LENGTH = 4000;
// invariant(db-column): size of incident_events.log_tail
export const INCIDENT_LOG_TAIL_MAX_LENGTH = 8000;
// invariant(wire): attempts are a small whole number; anything above is a client bug or a probe
export const INCIDENT_ATTEMPT_MAX = 1000;
// invariant(db-column): the largest value of a PostgreSQL integer column
export const INCIDENT_SEQUENCE_MAX = 2_147_483_647;
// invariant(security): how far `observed_at` may lie in the past, in days: an event older than retention is noise
export const INCIDENT_OBSERVED_MAX_AGE_DAYS = 30;

/** Opaque client ids: letters, digits and `_ . : -` only, so no path, URL or SQL text fits. */
export const INCIDENT_OPAQUE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/u;
export const INCIDENT_TRACE_ID_PATTERN = /^[0-9a-f]{32}$/u;
export const INCIDENT_SPAN_ID_PATTERN = /^[0-9a-f]{16}$/u;
export const INCIDENT_SHA256_PATTERN = /^[0-9a-f]{64}$/u;
// Two plain alternatives (a version, or a version with a tag) instead of an optional group: no nested quantifier.
export const INCIDENT_VERSION_PATTERN =
  /^\d{1,5}\.\d{1,5}\.\d{1,5}$|^\d{1,5}\.\d{1,5}\.\d{1,5}[-+][0-9A-Za-z.-]{1,40}$/u;
export const INCIDENT_ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/u;
export const INCIDENT_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u;
export const INCIDENT_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/u;
