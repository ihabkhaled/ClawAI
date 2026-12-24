import { z } from 'zod';

// invariant(security): bounds of one internal request; the classifier reads only a head and tail of the message
const MAX_MESSAGE = 200_000;
// invariant(security): longest id or type name any publisher sends
const MAX_LABEL = 128;
// invariant(security): most attachment types one request may name
const MAX_TYPES = 50;

/** One turn of a surface that never publishes `message.created` (Compare, Consensus, the labs). */
export const turnIntentRequestSchema = z.object({
  message: z.string().max(MAX_MESSAGE),
  userId: z.string().min(1).max(MAX_LABEL),
  threadId: z.string().max(MAX_LABEL).optional(),
  previousTurnKind: z.string().max(MAX_LABEL).optional(),
  attachmentMimeTypes: z.array(z.string().max(MAX_LABEL)).max(MAX_TYPES).optional(),
  /** Local-only turns never leave the server: only the plain reading answers them. */
  localOnly: z.boolean().optional(),
  /** Read by `parseFileManifest`, the same as the event field. */
  fileManifest: z.unknown(),
});

export type TurnIntentRequestDto = z.infer<typeof turnIntentRequestSchema>;
