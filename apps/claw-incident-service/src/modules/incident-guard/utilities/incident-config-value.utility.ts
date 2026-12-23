import {
  INCIDENT_ENROL_EVERYONE,
  INCIDENT_ENROLLED_USERS_MAX,
} from '../../incidents/constants/incident-config.constants';
import { INCIDENT_OPAQUE_ID_PATTERN } from '../../incidents/constants/incident-event-contract.constants';
import {
  IncidentConfigKey,
  IncidentSwitchValue,
} from '../../incidents/enums/incident-config-key.enum';
import type { IncidentConfigView } from '../../incidents/types/incident-config.types';
import type { IncidentConfigRow } from '../types/incident-guard.types';

export function parseEnrolledUsers(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');
}

/** The value of a key that has no row: OFF, or nobody enrolled. */
export function defaultConfigValue(key: IncidentConfigKey): string {
  return key === IncidentConfigKey.ENROLLED_USERS ? '' : IncidentSwitchValue.OFF;
}

/** The last check before a value is stored, whatever the caller validated. */
export function isStorableConfigValue(key: IncidentConfigKey, value: string): boolean {
  if (key !== IncidentConfigKey.ENROLLED_USERS) {
    return value === IncidentSwitchValue.ON || value === IncidentSwitchValue.OFF;
  }
  if (value === INCIDENT_ENROL_EVERYONE || value === '') return true;
  const ids = value.split(',');
  return (
    ids.length <= INCIDENT_ENROLLED_USERS_MAX &&
    ids.every((id) => INCIDENT_OPAQUE_ID_PATTERN.test(id))
  );
}

/**
 * What the audit row says. The enrolment list is written as a count: the audit is append-only, so a user id inside its
 * text could never be erased.
 */
export function describeConfigValue(key: IncidentConfigKey, value: string | undefined): string {
  if (key !== IncidentConfigKey.ENROLLED_USERS) return value ?? IncidentSwitchValue.OFF;
  return value === INCIDENT_ENROL_EVERYONE
    ? INCIDENT_ENROL_EVERYONE
    : `${String(parseEnrolledUsers(value).length)} accounts`;
}

export function toConfigView(
  key: IncidentConfigKey,
  row: IncidentConfigRow | undefined,
): IncidentConfigView {
  return {
    key,
    value: row?.value ?? defaultConfigValue(key),
    version: row?.version ?? 0,
    updatedBy: row?.updatedBy ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}
