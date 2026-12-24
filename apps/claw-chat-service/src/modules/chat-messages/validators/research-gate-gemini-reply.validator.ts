import { z } from 'zod';

const tokenCount = z.number().int().nonnegative().optional();

/** What the research gate reads of a Gemini chat-completions reply; any other field is ignored. */
export const geminiGateReplySchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable().optional() }).optional(),
      }),
    )
    .optional(),
  usage: z
    .object({
      prompt_tokens: tokenCount,
      completion_tokens: tokenCount,
    })
    .optional(),
});
