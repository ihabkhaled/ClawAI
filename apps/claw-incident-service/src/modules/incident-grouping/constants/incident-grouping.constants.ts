import { IncidentSeverity } from '../../incidents/enums/incident-stored.enum';

/** Lowest to highest: a group keeps the highest severity it has seen. */
export const INCIDENT_SEVERITY_ORDER: readonly IncidentSeverity[] = [
  IncidentSeverity.LOW,
  IncidentSeverity.MEDIUM,
  IncidentSeverity.HIGH,
  IncidentSeverity.CRITICAL,
];

/** First part of the hashed text; a new normalisation gets a new version so old and new groups never mix. */
export const INCIDENT_FINGERPRINT_DOMAIN = 'clawai-incident-fingerprint-v1';

/** Marks the counters of a feature (event type and version), so they never mix with those of one error. */
export const INCIDENT_FEATURE_PREFIX = 'feature:';
export const INCIDENT_FEATURE_OVERFLOW = 'feature:overflow';
// invariant(db-column): the prefix and this many hash characters fill incident_counters.fingerprint exactly
export const INCIDENT_FEATURE_HASH_LENGTH = 56;

// invariant(security): bounds how much attacker-written text takes part in one fingerprint
export const INCIDENT_FINGERPRINT_TEXT_MAX_LENGTH = 512;

/** Ids, hashes, numbers and spacing differ between two reports of one bug, so they become one mark. */
export const INCIDENT_UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu;
export const INCIDENT_LONG_HEX_PATTERN = /\b(?:0x)?[0-9a-f]{8,}\b/gu;
export const INCIDENT_DIGITS_PATTERN = /\d+/gu;
export const INCIDENT_SPACES_PATTERN = /\s+/gu;
export const INCIDENT_VARIABLE_MARK = '#';

/** The columns the grouping reads. No user text beyond the sanitized message. */
export const INCIDENT_GROUPING_SELECT = {
  eventId: true,
  userId: true,
  eventType: true,
  outcome: true,
  errorCode: true,
  toolName: true,
  operationClass: true,
  stackFingerprint: true,
  sanitizedMessage: true,
  extensionVersion: true,
  receivedAt: true,
  attempt: true,
} as const;

// invariant(security): outlives the day it counts, so a cardinality set never expires while its day is open
export const INCIDENT_CARDINALITY_KEY_SECONDS = 172_800;

/** 1 when the group is known today or was added under the cap, 0 when it must go to the overflow group. */
export const INCIDENT_CARDINALITY_SCRIPT = `
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 1 end
if redis.call('SCARD', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
redis.call('SADD', KEYS[1], ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return 1
`;
