import type { IncidentEventCreateInput } from '../../../generated/prisma';
import {
  INCIDENT_POLICY_VERSION,
  INCIDENT_SCHEMA_VERSION,
} from '../../incidents/constants/incident-event-contract.constants';
import type { IncidentEventToStore } from '../../incidents/types/incident-event.types';

/** The stored row. The text comes from the sanitizer's answer only; the event's own text has no way in. */
export function toEventRow(input: IncidentEventToStore): IncidentEventCreateInput {
  const { event, sender, text } = input;
  return {
    eventId: event.event_id,
    userId: sender.userId,
    installationId: sender.installationId,
    keyId: sender.keyId,
    schemaVersion: INCIDENT_SCHEMA_VERSION,
    eventType: event.event_type,
    observedAt: new Date(event.observed_at),
    sequence: event.sequence,
    sessionId: event.session_id,
    runId: event.run_id,
    stepId: event.step_id,
    toolCallId: event.tool_call_id,
    traceId: event.trace_id,
    spanId: event.span_id,
    extensionVersion: event.extension_version,
    backendVersion: event.backend_version,
    osFamily: event.os_family,
    providerId: event.provider_id,
    modelId: event.model_id,
    toolName: event.tool_name,
    toolVersion: event.tool_version,
    operationClass: event.operation_class,
    errorCode: event.error_code,
    stackFingerprint: event.stack_fingerprint,
    sanitizedMessage: text.message,
    logTail: text.logTail,
    severityHint: event.severity_hint,
    attempt: event.attempt_count,
    elapsedBucket: event.elapsed_bucket,
    outcome: event.outcome,
    retryable: event.retryable,
    recoveryResult: event.recovery_result,
    evidenceRef: event.evidence_ref,
    consentCategory: event.consent_category,
    contentHash: input.contentHash,
    batchHash: input.batchHash,
    sanitizerFlags: text.flags,
    policyVersion: INCIDENT_POLICY_VERSION,
    trustStatus: text.trustStatus,
    quarantineReason: text.quarantineReason,
    receivedAt: input.receivedAt,
    expiresAt: input.expiresAt,
  };
}
