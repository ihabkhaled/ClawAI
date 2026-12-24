import { z } from 'zod';

import {
  INCIDENT_ATTEMPT_MAX,
  INCIDENT_BATCH_CEILING,
  INCIDENT_ERROR_CODE_PATTERN,
  INCIDENT_LOG_TAIL_MAX_LENGTH,
  INCIDENT_MESSAGE_MAX_LENGTH,
  INCIDENT_MODEL_ID_PATTERN,
  INCIDENT_NAME_PATTERN,
  INCIDENT_OPAQUE_ID_PATTERN,
  INCIDENT_SCHEMA_VERSION,
  INCIDENT_SEQUENCE_MAX,
  INCIDENT_SHA256_PATTERN,
  INCIDENT_SPAN_ID_PATTERN,
  INCIDENT_TRACE_ID_PATTERN,
  INCIDENT_VERSION_PATTERN,
} from '../constants/incident-event-contract.constants';
import {
  IncidentConsentCategory,
  IncidentElapsedBucket,
  IncidentOperationClass,
  IncidentRecoveryResult,
} from '../enums/incident-event-contract.enum';
import {
  IncidentEventType,
  IncidentOsFamily,
  IncidentOutcome,
  IncidentSeverity,
} from '../enums/incident-stored.enum';

/**
 * One event of contract v1, exactly as it is on the wire (snake_case). Strict: any other field, such as a tenant,
 * a role, a final severity, a path or a destination, refuses the batch. `observed_at` bounds against the clock,
 * JSON depth, `$` or dotted keys, duplicate keys, NUL and lone surrogates are checked by the ingest module.
 */
export const incidentEventSchema = z.strictObject({
  event_id: z.uuid(),
  event_type: z.enum(IncidentEventType),
  observed_at: z.iso.datetime(),
  sequence: z.number().int().min(0).max(INCIDENT_SEQUENCE_MAX),
  session_id: z.string().regex(INCIDENT_OPAQUE_ID_PATTERN).optional(),
  run_id: z.string().regex(INCIDENT_OPAQUE_ID_PATTERN).optional(),
  step_id: z.string().regex(INCIDENT_OPAQUE_ID_PATTERN).optional(),
  tool_call_id: z.string().regex(INCIDENT_OPAQUE_ID_PATTERN).optional(),
  trace_id: z.string().regex(INCIDENT_TRACE_ID_PATTERN).optional(),
  span_id: z.string().regex(INCIDENT_SPAN_ID_PATTERN).optional(),
  extension_version: z.string().regex(INCIDENT_VERSION_PATTERN),
  backend_version: z.string().regex(INCIDENT_VERSION_PATTERN).optional(),
  os_family: z.enum(IncidentOsFamily),
  provider_id: z.string().max(64).regex(INCIDENT_NAME_PATTERN).optional(),
  model_id: z.string().regex(INCIDENT_MODEL_ID_PATTERN).optional(),
  tool_name: z.string().regex(INCIDENT_NAME_PATTERN).optional(),
  tool_version: z.string().max(64).regex(INCIDENT_NAME_PATTERN).optional(),
  operation_class: z.enum(IncidentOperationClass).optional(),
  error_code: z.string().regex(INCIDENT_ERROR_CODE_PATTERN).optional(),
  message: z.string().max(INCIDENT_MESSAGE_MAX_LENGTH).optional(),
  log_tail: z.string().max(INCIDENT_LOG_TAIL_MAX_LENGTH).optional(),
  stack_fingerprint: z.string().regex(INCIDENT_SHA256_PATTERN).optional(),
  severity_hint: z.enum(IncidentSeverity).optional(),
  attempt_count: z.number().int().min(0).max(INCIDENT_ATTEMPT_MAX),
  elapsed_bucket: z.enum(IncidentElapsedBucket).optional(),
  outcome: z.enum(IncidentOutcome),
  retryable: z.boolean(),
  recovery_result: z.enum(IncidentRecoveryResult).optional(),
  /** An opaque id. It is never fetched, opened or resolved. */
  evidence_ref: z.string().regex(INCIDENT_OPAQUE_ID_PATTERN).optional(),
  consent_category: z.enum(IncidentConsentCategory),
});

/** `installation_id` is per batch and must equal the one stored with the signing key, else the one 401. */
export const incidentBatchSchema = z.strictObject({
  schema_version: z.literal(INCIDENT_SCHEMA_VERSION),
  installation_id: z.uuid(),
  events: z.array(incidentEventSchema).min(1).max(INCIDENT_BATCH_CEILING),
});

export type IncidentEventDto = z.infer<typeof incidentEventSchema>;
export type IncidentBatchDto = z.infer<typeof incidentBatchSchema>;
