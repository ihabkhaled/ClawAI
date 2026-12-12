import { z } from 'zod';

export const userDeletedEventSchema = z.object({
  eventId: z.string().min(1).max(100),
  userId: z.string().min(1).max(128),
  deletedAt: z.string().datetime(),
  // The same event is published again at +1 h (round 1) and +24 h (round 2).
  round: z.number().int().min(0).max(10).optional(),
});

export type UserDeletedEvent = z.infer<typeof userDeletedEventSchema>;
