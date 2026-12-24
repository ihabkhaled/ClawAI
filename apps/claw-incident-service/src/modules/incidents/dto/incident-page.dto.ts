import { z } from 'zod';

import { INCIDENT_KEY_ID_PATTERN } from '../constants/incident-signature.constants';
import { INCIDENT_PAGE_DEFAULT, INCIDENT_PAGE_MAX } from '../constants/incident-page.constants';

const limitSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(INCIDENT_PAGE_MAX)
  .default(INCIDENT_PAGE_DEFAULT);

/** Lists of events. The cursor is the `eventId` of the last row of the page before. */
export const incidentEventPageSchema = z.strictObject({
  limit: limitSchema,
  cursor: z.uuid().optional(),
});

/** Lists of incidents and audit rows. The cursor is the `id` of the last row of the page before. */
export const incidentRowPageSchema = z.strictObject({
  limit: limitSchema,
  cursor: z.string().regex(INCIDENT_KEY_ID_PATTERN).optional(),
});

export type IncidentEventPageDto = z.infer<typeof incidentEventPageSchema>;
export type IncidentRowPageDto = z.infer<typeof incidentRowPageSchema>;
