import type { Incident, IncidentAudit } from '../../../generated/prisma';
import type { UpdateIncidentConfigDto } from '../../incidents/dto/incident-admin.dto';
import type { IncidentAuditView } from '../../incidents/types/incident-audit.types';
import type { IncidentView, QuarantinedEventView } from '../../incidents/types/incident-view.types';
import type { QuarantinedEventRow } from '../types/incident-admin.types';

/** A count under the floor is hidden: a very small group could point at one person. */
export function toIncidentView(row: Incident, smallCountFloor: number): IncidentView {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    component: row.component,
    version: row.version,
    count: row.count < smallCountFloor ? null : row.count,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    state: row.state,
    severity: row.severity,
    affectedVersions: [...row.affectedVersions],
  };
}

export function toQuarantinedEventView(row: QuarantinedEventRow): QuarantinedEventView {
  return {
    eventId: row.eventId,
    eventType: row.eventType,
    receivedAt: row.receivedAt.toISOString(),
    extensionVersion: row.extensionVersion,
    toolName: row.toolName,
    errorCode: row.errorCode,
    message: row.sanitizedMessage,
    logTail: row.logTail,
    flags: [...row.sanitizerFlags],
    quarantineReason: row.quarantineReason,
  };
}

export function toIncidentAuditView(row: IncidentAudit): IncidentAuditView {
  return {
    id: row.id,
    actorId: row.actorId,
    action: row.action,
    target: row.target,
    before: row.before,
    after: row.after,
    reason: row.reason,
    at: row.at.toISOString(),
  };
}

/** The stored text of a change: the switch value, `*`, or the distinct account ids joined by commas. */
export function toStoredConfigValue(value: UpdateIncidentConfigDto['value']): string {
  return Array.isArray(value) ? [...new Set(value)].join(',') : value;
}
