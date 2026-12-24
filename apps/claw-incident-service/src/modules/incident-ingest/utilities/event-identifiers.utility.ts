import type { IncidentEventDto } from '../../incidents/dto/incident-event.dto';
import { IncidentQuarantineReason } from '../../incidents/enums/incident-stored.enum';
import { CORE_VERSION, UNKNOWN_VERSION } from '../constants/incident-ingest.constants';
import {
  IDENTIFIER_JOINERS,
  IDENTIFIER_SENTENCE_WORDS,
} from '../constants/incident-sanitizer.constants';
import { asksForAction } from './report-content.utility';
import { containsSecret } from './secret-redaction.utility';

/** The short fields whose pattern still leaves room for a key or a sentence, such as `ignore_all_previous_rules`. */
function openIdentifiers(event: IncidentEventDto): string[] {
  return [
    event.session_id,
    event.run_id,
    event.step_id,
    event.tool_call_id,
    event.provider_id,
    event.model_id,
    event.tool_name,
    event.tool_version,
    event.error_code,
    event.evidence_ref,
    event.extension_version,
    event.backend_version,
  ].filter((value) => value !== undefined);
}

function isInstruction(value: string): boolean {
  const words = value.split(IDENTIFIER_JOINERS);
  return words.length >= IDENTIFIER_SENTENCE_WORDS && asksForAction(words.join(' '));
}

function withoutSecret(value: string | undefined): string | undefined {
  return value !== undefined && containsSecret(value) ? undefined : value;
}

/** Drops each short field that holds a credential. The required version keeps its three numbers. */
export function dropSecretIdentifiers(event: IncidentEventDto): IncidentEventDto {
  const [coreVersion = UNKNOWN_VERSION] = CORE_VERSION.exec(event.extension_version) ?? [];
  return {
    ...event,
    session_id: withoutSecret(event.session_id),
    run_id: withoutSecret(event.run_id),
    step_id: withoutSecret(event.step_id),
    tool_call_id: withoutSecret(event.tool_call_id),
    provider_id: withoutSecret(event.provider_id),
    model_id: withoutSecret(event.model_id),
    tool_name: withoutSecret(event.tool_name),
    tool_version: withoutSecret(event.tool_version),
    error_code: withoutSecret(event.error_code),
    evidence_ref: withoutSecret(event.evidence_ref),
    extension_version: withoutSecret(event.extension_version) ?? coreVersion,
    backend_version: withoutSecret(event.backend_version),
  };
}

export function identifierReasons(event: IncidentEventDto): IncidentQuarantineReason[] {
  const values = openIdentifiers(event);
  return [
    ...(values.some(containsSecret) ? [IncidentQuarantineReason.SECRET_DETECTED] : []),
    ...(values.some(isInstruction) ? [IncidentQuarantineReason.ACTION_REQUEST] : []),
  ];
}
