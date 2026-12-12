import { z } from 'zod';

export const userDeletedEventSchema = z.object({
  eventId: z.string().min(1).max(100),
  userId: z.string().min(1).max(128),
  deletedAt: z.string().datetime(),
  round: z.number().int().min(0).max(10).optional(),
});

export type UserDeletedEvent = z.infer<typeof userDeletedEventSchema>;
