import { LinkFileResultCode } from '@claw/shared-types';
import { z } from 'zod';

// invariant(wire): the longest message id a slot is named by; its key must fit auth-service's request id.
const MAX_MESSAGE_ID_CHARS = 64;
const counter = z.number().int().min(0);

/** Names the daily slot of one asked file, the same for every repeat of the request. */
export const fileSlotSchema = z.strictObject({
  userMessageId: z.string().min(1).max(MAX_MESSAGE_ID_CHARS),
  operationIndex: counter,
  regenerateCounter: counter,
});

/** A delivered link file as it is kept for a repeated request. */
export const deliveredLinkFileSchema = z.object({
  code: z.literal(LinkFileResultCode.DELIVERED),
  sourceName: z.string(),
  sourceMimeType: z.string().optional(),
  output: z.object({
    fileId: z.string(),
    filename: z.string(),
    mimeType: z.string(),
    sizeBytes: z.number(),
    width: z.number().optional(),
    height: z.number().optional(),
  }),
});

/** A packed archive, or the files taken out of it, as it is kept for a repeated request. */
export const archiveOutputSchema = z.object({
  fileId: z.string(),
  filename: z.string(),
  sizeBytes: z.number(),
  encrypted: z.boolean(),
  weakEncryption: z.boolean(),
  others: z.array(z.object({ fileId: z.string(), filename: z.string() })).optional(),
});
