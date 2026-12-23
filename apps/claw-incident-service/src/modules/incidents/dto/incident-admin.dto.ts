import { z } from 'zod';

import {
  INCIDENT_ENROL_EVERYONE,
  INCIDENT_ENROLLED_USERS_MAX,
  INCIDENT_SWITCH_KEYS,
} from '../constants/incident-config.constants';
import {
  INCIDENT_REASON_MAX_LENGTH,
  INCIDENT_REASON_MIN_LENGTH,
} from '../constants/incident-page.constants';
import { INCIDENT_KEY_ID_PATTERN } from '../constants/incident-signature.constants';
import { INCIDENT_OPAQUE_ID_PATTERN } from '../constants/incident-event-contract.constants';
import { IncidentConfigKey, IncidentSwitchValue } from '../enums/incident-config-key.enum';
import { IncidentState } from '../enums/incident-stored.enum';
import { incidentRowPageSchema } from './incident-page.dto';

const reasonSchema = z
  .string()
  .trim()
  .min(INCIDENT_REASON_MIN_LENGTH)
  .max(INCIDENT_REASON_MAX_LENGTH);

/** 0 means "no row yet"; any other value is the version the admin read. */
const expectedVersionSchema = z.number().int().min(0);

const switchUpdateSchema = z.strictObject({
  key: z.enum(INCIDENT_SWITCH_KEYS),
  value: z.enum(IncidentSwitchValue),
  expectedVersion: expectedVersionSchema,
  reason: reasonSchema,
});

const enrolmentUpdateSchema = z.strictObject({
  key: z.literal(IncidentConfigKey.ENROLLED_USERS),
  value: z.union([
    z.literal(INCIDENT_ENROL_EVERYONE),
    z.array(z.string().regex(INCIDENT_OPAQUE_ID_PATTERN)).max(INCIDENT_ENROLLED_USERS_MAX),
  ]),
  expectedVersion: expectedVersionSchema,
  reason: reasonSchema,
});

/** `PUT /incidents/admin/config`: one key per call, so every change has its own audit row. */
export const updateIncidentConfigSchema = z.discriminatedUnion('key', [
  switchUpdateSchema,
  enrolmentUpdateSchema,
]);

export const incidentAdminListSchema = incidentRowPageSchema.extend({
  state: z.enum(IncidentState).optional(),
});

export const incidentIdParamSchema = z.string().regex(INCIDENT_KEY_ID_PATTERN);
export const incidentEventIdParamSchema = z.uuid();

/** `POST /incidents/admin/quarantine/:eventId/release`. */
export const releaseQuarantineSchema = z.strictObject({ reason: reasonSchema });

export type UpdateIncidentConfigDto = z.infer<typeof updateIncidentConfigSchema>;
export type IncidentAdminListDto = z.infer<typeof incidentAdminListSchema>;
export type ReleaseQuarantineDto = z.infer<typeof releaseQuarantineSchema>;
