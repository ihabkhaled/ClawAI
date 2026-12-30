import { z } from 'zod';

export const modelTokenPricesSchema = z.array(
  z.object({
    provider: z.string(),
    model: z.string(),
    costClass: z.string(),
    inputPerMillionMicroUsd: z.number().int().nonnegative(),
    outputPerMillionMicroUsd: z.number().int().nonnegative(),
  }),
);
