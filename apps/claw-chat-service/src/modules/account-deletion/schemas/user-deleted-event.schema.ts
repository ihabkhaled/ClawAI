import { z } from 'zod';

/**
 * The `user.deleted` event auth-service publishes. The same event (same `eventId`) is published
 * again at +1h and +24h with `round` 1 and 2, so a handler must be safe to run again.
 */
export const userDeletedEventSchema = z.object({
  eventId: z.string().min(1).max(100),
  userId: z.string().min(1).max(128),
  deletedAt: z.string().datetime(),
  round: z.number().int().min(0).max(10).optional(),
});

export type UserDeletedEvent = z.infer<typeof userDeletedEventSchema>;
