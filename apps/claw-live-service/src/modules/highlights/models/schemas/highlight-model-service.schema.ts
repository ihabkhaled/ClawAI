import { z } from 'zod';

const tokenCount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** The hold chat left open for its caller to charge or release (ADR-250). */
export const highlightChatSettlementSchema = z.object({
  reservationId: z.string().max(100).nullable(),
  usage: z.object({
    promptTokens: tokenCount,
    completionTokens: tokenCount,
    cachedPromptTokens: tokenCount,
    cacheCreationPromptTokens: tokenCount.optional(),
    audioPromptTokens: tokenCount.optional(),
    cachedAudioPromptTokens: tokenCount.optional(),
    reasoningTokens: tokenCount,
  }),
  toolCalls: tokenCount,
});

/** `highlight_model_calls.pending_settlement`. */
export const highlightPendingSettlementSchema = z.object({
  chatRequestId: z.string().min(1).max(200),
  /** The platform cost row of the dial, removed once the user paid. */
  dialKey: z.string().min(1).max(300),
  settlement: highlightChatSettlementSchema,
});

/** chat-service `internal/chat/generate/settle` 200 body. */
export const highlightChatSettleReplySchema = z.object({
  settled: z.boolean(),
  costMicroUsd: tokenCount.optional(),
});

/** chat-service `internal/chat/generate` 200 body: only the fields read here. */
export const highlightChatReplySchema = z.object({
  content: z.string(),
  inputTokens: tokenCount.optional(),
  outputTokens: tokenCount.optional(),
  clamped: z.boolean().default(false),
  costMicroUsd: tokenCount.optional(),
  platformPaid: z.boolean().default(false),
  /** Thinking tokens the provider billed but left out of `outputTokens`. */
  unreportedOutputTokens: tokenCount.optional(),
  settlement: highlightChatSettlementSchema.optional(),
});

/** chat-service error body. */
export const highlightChatErrorSchema = z.object({ code: z.string().max(100).optional() });

export const highlightConnectorConfigSchema = z.object({
  apiKey: z.string().min(1),
  baseUrl: z.string().nullish(),
});

export const highlightOpenAiReplySchema = z.object({
  // Gemini sends a message with no `content` key when the whole budget went to thinking: the call
  // was billed, so it must still be read and priced.
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1),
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
      // Read only to find a replacement for a pick that failed (ADR-255).
      modalitiesOut: z.array(z.string()).optional(),
      mediaKind: z.string().optional(),
      exposure: z.string().optional(),
      kind: z.string().optional(),
      inputCostPerMTokMicroUsd: z.number().nonnegative().optional(),
      outputCostPerMTokMicroUsd: z.number().nonnegative().optional(),
    }),
  ),
});

/** connector-service `health-snapshot`: each connector's published state. */
export const highlightHealthSnapshotSchema = z.object({
  connectors: z.array(z.object({ provider: z.string(), status: z.string() })),
});

export const highlightExposedSchema = z.object({
  valid: z.array(z.object({ provider: z.string(), model: z.string() })),
});
