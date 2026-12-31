import { z } from 'zod';

/**
 * The request chat-service sends when publishing a conversation that carries
 * images.
 *
 * The copy's mime type and size are read from the source row, because a caller that
 * could name them could also mislabel them. The owner is named only to be compared:
 * a message can carry the id of a file that is not its author's.
 */
export const publishCopySchema = z.object({
  sourceFileId: z.string().trim().min(1).max(128),
  /** The owner of the share. A picture of anybody else is never copied. */
  ownerUserId: z.string().trim().min(1).max(128),
});

export type PublishCopyDto = z.infer<typeof publishCopySchema>;
