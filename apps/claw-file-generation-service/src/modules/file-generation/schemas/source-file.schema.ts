import { z } from 'zod';

/** What a renderer needs of file-service's `metadata-internal` answer. */
export const sourceFileSchema = z.object({
  userId: z.string(),
  filename: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  retentionExpiresAt: z.coerce.date().nullable().default(null),
});
