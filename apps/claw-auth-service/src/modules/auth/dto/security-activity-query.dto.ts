import { z } from 'zod';

export const securityActivityQuerySchema = z.object({
  after: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
});

export type SecurityActivityQueryDto = z.infer<typeof securityActivityQuerySchema>;
