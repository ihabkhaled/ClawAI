import type { IncidentQuarantineReason } from '../../incidents/enums/incident-stored.enum';
import { QUARANTINE_REASON_ORDER } from '../constants/incident-ingest.constants';

/** The most serious of the reasons found, or null when there is none. */
export function firstReason(
  reasons: readonly IncidentQuarantineReason[],
): IncidentQuarantineReason | null {
  return QUARANTINE_REASON_ORDER.find((reason) => reasons.includes(reason)) ?? null;
}
