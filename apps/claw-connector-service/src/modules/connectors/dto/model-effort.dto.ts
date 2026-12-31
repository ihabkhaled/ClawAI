import { z } from 'zod';

// Inbound contracts for the effort part of two THIRD PARTY responses. Anything else is dropped.

/** Anthropic `GET /v1/models`: `capabilities.effort.<level>.supported`. */
export const anthropicEffortSchema = z.object({
  effort: z.record(z.string(), z.unknown()),
});

export const anthropicEffortLevelSchema = z.object({ supported: z.literal(true) });

/** Ollama `POST /api/show`: `thinking.values`; booleans mean on/off only and are ignored. */
export const ollamaThinkingSchema = z.object({
  thinking: z.object({ values: z.array(z.unknown()).max(16) }),
});
