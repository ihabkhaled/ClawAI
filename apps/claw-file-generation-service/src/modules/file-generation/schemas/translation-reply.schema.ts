import { z } from 'zod';

/** chat-service's `internal/chat/generate` answer, as far as a translation reads it. */
export const chatGenerateReplySchema = z.object({
  content: z.string(),
  provider: z.string(),
  model: z.string(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  /** Credit holds that already wrote the usage row of this call. */
  settledReservationIds: z.array(z.string()).optional(),
});

export const translatedSegmentsSchema = z.object({
  segments: z.array(z.object({ id: z.string(), text: z.string() })),
});
