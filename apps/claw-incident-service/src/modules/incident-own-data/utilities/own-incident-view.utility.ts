import type { OwnIncidentEventView } from '../../incidents/types/incident-view.types';
import type { OwnIncidentEventRow } from '../types/incident-own-data.types';

export function toOwnIncidentEventView(row: OwnIncidentEventRow): OwnIncidentEventView {
  return {
    eventId: row.eventId,
    eventType: row.eventType,
    observedAt: row.observedAt.toISOString(),
    receivedAt: row.receivedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    extensionVersion: row.extensionVersion,
    toolName: row.toolName,
    errorCode: row.errorCode,
    outcome: row.outcome,
    message: row.sanitizedMessage,
    logTail: row.logTail,
    trustStatus: row.trustStatus,
  };
}
