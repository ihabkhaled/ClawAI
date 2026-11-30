import { z } from 'zod';

const tokenCount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** chat-service `internal/chat/generate` 200 body: only the fields read here. */
export const highlightChatReplySchema = z.object({
  content: z.string(),
  inputTokens: tokenCount.optional(),
  outputTokens: tokenCount.optional(),
  clamped: z.boolean().default(false),
  costMicroUsd: tokenCount.optional(),
  platformPaid: z.boolean().default(false),
});

/** chat-service error body. */
export const highlightChatErrorSchema = z.object({ code: z.string().max(100).optional() });

export const highlightConnectorConfigSchema = z.object({
  apiKey: z.string().min(1),
  baseUrl: z.string().nullish(),
});

export const highlightOpenAiReplySchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z
    .object({ prompt_tokens: tokenCount.optional(), completion_tokens: tokenCount.optional() })
    .nullish(),
});

export const highlightOllamaReplySchema = z.object({
  message: z.object({ content: z.string() }),
  prompt_eval_count: tokenCount.optional(),
  eval_count: tokenCount.optional(),
});

export const highlightSnapshotSchema = z.object({
  models: z.array(
    z.object({
      provider: z.string(),
      modelKey: z.string(),
      modalitiesIn: z.array(z.string()).optional(),
    }),
  ),
});

export const highlightExposedSchema = z.object({
  valid: z.array(z.object({ provider: z.string(), model: z.string() })),
});
