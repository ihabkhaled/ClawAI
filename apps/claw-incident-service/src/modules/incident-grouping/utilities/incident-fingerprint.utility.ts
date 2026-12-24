import { INCIDENT_OVERFLOW_FINGERPRINT } from '../../incidents/constants/incident-redis.constants';
import {
  IncidentEventType,
  IncidentOutcome,
  IncidentSeverity,
} from '../../incidents/enums/incident-stored.enum';
import { sha256Hex } from '../../incidents/utilities/incident-signature.utility';
import {
  INCIDENT_DIGITS_PATTERN,
  INCIDENT_FEATURE_HASH_LENGTH,
  INCIDENT_FEATURE_PREFIX,
  INCIDENT_FINGERPRINT_DOMAIN,
  INCIDENT_FINGERPRINT_TEXT_MAX_LENGTH,
  INCIDENT_LONG_HEX_PATTERN,
  INCIDENT_SEVERITY_ORDER,
  INCIDENT_SPACES_PATTERN,
  INCIDENT_UUID_PATTERN,
  INCIDENT_VARIABLE_MARK,
} from '../constants/incident-grouping.constants';
import type {
  IncidentGroup,
  IncidentGroupIdentity,
  IncidentGroupingEvent,
  IncidentPlacement,
} from '../types/incident-grouping.types';

/** One spelling of a message: Unicode form, letter case, ids, numbers and spacing no longer matter. */
export function normaliseIncidentMessage(message: string | null): string {
  return (message ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(INCIDENT_UUID_PATTERN, INCIDENT_VARIABLE_MARK)
    .replaceAll(INCIDENT_LONG_HEX_PATTERN, INCIDENT_VARIABLE_MARK)
    .replaceAll(INCIDENT_DIGITS_PATTERN, INCIDENT_VARIABLE_MARK)
    .replaceAll(INCIDENT_SPACES_PATTERN, ' ')
    .trim()
    .slice(0, INCIDENT_FINGERPRINT_TEXT_MAX_LENGTH);
}

/**
 * The server's own fingerprint. The client's stack hash is only one input next to the other checked fields, so a
 * report that copies another report's stack hash does not join its group unless everything else matches too.
 */
export function computeIncidentIdentity(event: IncidentGroupingEvent): IncidentGroupIdentity {
  const parts = [
    INCIDENT_FINGERPRINT_DOMAIN,
    event.eventType,
    event.outcome,
    event.errorCode,
    event.toolName,
    event.operationClass,
    event.stackFingerprint,
    normaliseIncidentMessage(event.sanitizedMessage),
  ];
  return {
    fingerprint: sha256Hex(JSON.stringify(parts)),
    component: event.toolName ?? event.eventType,
    version: event.extensionVersion,
  };
}

/** The one group everything past an account's daily cap falls into. */
export function overflowIncidentIdentity(): IncidentGroupIdentity {
  return {
    fingerprint: INCIDENT_OVERFLOW_FINGERPRINT,
    component: INCIDENT_OVERFLOW_FINGERPRINT,
    version: INCIDENT_OVERFLOW_FINGERPRINT,
  };
}

/** One text per identity. All three parts count, so varying only the version or the tool name is capped too. */
export function incidentIdentityKey(identity: IncidentGroupIdentity): string {
  return JSON.stringify([identity.fingerprint, identity.component, identity.version]);
}

/** The counter key that successes and failures of one event type and version share. */
export function incidentFeatureKey(eventType: IncidentEventType, version: string): string {
  const hash = sha256Hex(JSON.stringify([eventType, version]));
  return `${INCIDENT_FEATURE_PREFIX}${hash.slice(0, INCIDENT_FEATURE_HASH_LENGTH)}`;
}

/**
 * How many occurrences claimed events stand for. A SUCCESS event is a total: its `attempt` says how many succeeded.
 * On any other outcome `attempt` is the number of the try (first, second, third), each sent as its own event, so
 * adding it up would count three failures as six.
 */
export function countOccurrences(
  outcome: IncidentOutcome,
  claimed: readonly Pick<IncidentGroupingEvent, 'attempt'>[],
): number {
  return outcome === IncidentOutcome.SUCCESS
    ? claimed.reduce((total, { attempt }) => total + attempt, 0)
    : claimed.length;
}

export function utcDay(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/** Never CRITICAL: a report alone is not evidence enough for that. The client's hint is ignored. */
export function deriveIncidentSeverity(
  eventType: IncidentEventType,
  outcome: IncidentOutcome,
): IncidentSeverity {
  if (outcome === IncidentOutcome.SUCCESS || outcome === IncidentOutcome.CANCELLED) {
    return IncidentSeverity.LOW;
  }
  return eventType === IncidentEventType.EXTENSION || eventType === IncidentEventType.RECOVERY
    ? IncidentSeverity.HIGH
    : IncidentSeverity.MEDIUM;
}

export function higherIncidentSeverity(
  left: IncidentSeverity,
  right: IncidentSeverity,
): IncidentSeverity {
  return INCIDENT_SEVERITY_ORDER.indexOf(left) >= INCIDENT_SEVERITY_ORDER.indexOf(right)
    ? left
    : right;
}

export function earlierDate(left: Date, right: Date): Date {
  return left <= right ? left : right;
}

export function laterDate(left: Date, right: Date): Date {
  return left >= right ? left : right;
}

/** Adds one event to the group it belongs to, creating the group when it is the first. */
export function addToIncidentGroups(
  groups: Map<string, IncidentGroup>,
  placement: IncidentPlacement,
  event: IncidentGroupingEvent,
): void {
  const day = utcDay(event.receivedAt);
  const identityKey = placement.incident === null ? null : incidentIdentityKey(placement.incident);
  const key = JSON.stringify([identityKey, placement.feature, event.outcome, day.getTime()]);
  const severity = deriveIncidentSeverity(event.eventType, event.outcome);
  const group = groups.get(key);
  if (group === undefined) {
    groups.set(key, {
      ...placement,
      eventIds: [event.eventId],
      outcome: event.outcome,
      day,
      severity,
      firstSeenAt: event.receivedAt,
      lastSeenAt: event.receivedAt,
    });
    return;
  }
  group.eventIds.push(event.eventId);
  group.severity = higherIncidentSeverity(group.severity, severity);
  group.firstSeenAt = earlierDate(group.firstSeenAt, event.receivedAt);
  group.lastSeenAt = laterDate(group.lastSeenAt, event.receivedAt);
}
