import { z } from 'zod';

/** The model the picker is on; both absent for Auto, Compare and the labs. */
export const effortOptionsQuerySchema = z
  .object({
    provider: z.string().min(1).max(64).optional(),
    model: z.string().min(1).max(200).optional(),
  })
  .strict();

export type EffortOptionsQueryDto = z.infer<typeof effortOptionsQuerySchema>;
