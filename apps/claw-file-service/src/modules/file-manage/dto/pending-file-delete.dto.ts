import { z } from 'zod';

/** What is read back from Redis for a confirmation token. */
export const pendingFileDeleteSchema = z.object({
  userId: z.string(),
  fileIds: z.array(z.string()),
});
