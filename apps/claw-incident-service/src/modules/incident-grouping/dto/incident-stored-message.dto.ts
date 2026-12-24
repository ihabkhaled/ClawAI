import { z } from 'zod';

import { INCIDENT_BATCH_CEILING } from '../../incidents/constants/incident-event-contract.constants';

/** The queue message. Anything else is a poison message: refused, retried a bounded number of times, dead-lettered. */
export const incidentStoredMessageSchema = z.strictObject({
  eventIds: z.array(z.uuid()).min(1).max(INCIDENT_BATCH_CEILING),
});
