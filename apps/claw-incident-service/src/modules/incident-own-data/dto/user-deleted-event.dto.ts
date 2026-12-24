import { z } from 'zod';

/** `EventPattern.USER_DELETED` (ADR-266, ADR-293). Not strict: the publisher may add fields. */
export const userDeletedEventSchema = z.object({
  eventId: z.string().min(1).max(100),
  userId: z.string().min(1).max(128),
});
