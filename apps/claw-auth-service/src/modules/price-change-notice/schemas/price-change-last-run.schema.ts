import { z } from 'zod';

export const priceChangeLastRunSchema = z.object({
  at: z.string().datetime(),
  sent: z.number().int().min(0),
  refused: z.number().int().min(0),
  mailReached: z.boolean(),
});
