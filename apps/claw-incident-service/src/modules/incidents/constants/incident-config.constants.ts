import { IncidentConfigKey } from '../enums/incident-config-key.enum';

/** The keys that hold ON or OFF. */
export const INCIDENT_SWITCH_KEYS = [
  IncidentConfigKey.INGEST,
  IncidentConfigKey.UPLOADS,
  IncidentConfigKey.KEY_REGISTRATION,
  IncidentConfigKey.GROUPING,
  IncidentConfigKey.TRIAGE,
  IncidentConfigKey.REPAIR_JOBS,
  IncidentConfigKey.PR_CREATION,
  IncidentConfigKey.RELEASE_AUTOMATION,
  IncidentConfigKey.MODEL_TEAM,
] as const;

/** `enrolled_users` value that enrols every account. */
export const INCIDENT_ENROL_EVERYONE = '*';
// invariant(security): bounds the enrolment list an admin may paste; a wider rollout uses the everyone value
export const INCIDENT_ENROLLED_USERS_MAX = 500;
