import { z } from 'zod';

/**
 * The `user.deleted` event. The same eventId is re-published later (round 1 at +1h, round 2 at
 * +24h) to catch late writes and failed consumers, so `round` is optional and never changes what
 * the handler does.
 */
export const userDeletedEventSchema = z.object({
  eventId: z.string().min(1).max(100),
  userId: z.string().min(1).max(128),
  deletedAt: z.string().datetime(),
  round: z.number().int().min(0).max(10).optional(),
});

export type UserDeletedEvent = z.infer<typeof userDeletedEventSchema>;
