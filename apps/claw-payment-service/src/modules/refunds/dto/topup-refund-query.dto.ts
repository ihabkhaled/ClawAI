import { z } from 'zod';

export const topupTransactionsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export type TopupTransactionsQueryDto = z.infer<typeof topupTransactionsQuerySchema>;
