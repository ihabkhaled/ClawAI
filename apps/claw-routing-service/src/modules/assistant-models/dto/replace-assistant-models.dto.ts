import { z } from 'zod';
import { RouterProvider } from '../../../generated/prisma';

/** One candidate in the declarative replace. No `id` and no `order`: array
 * position IS the order, so add, remove and reorder are one request. */
// invariant(wire): the longest per-call wait an admin may save; the DEEP_RESEARCH_WRITER seed waits 180 s per section, so
// the cap must not sit below any seeded row or the admin screen could never save the list unchanged.
export const ASSISTANT_MODEL_TIMEOUT_MAX_MS = 180_000;

const assistantModelInputSchema = z
  .object({
    provider: z.nativeEnum(RouterProvider),
    modelAlias: z.string().min(1).max(200),
    deploymentId: z.string().min(1).max(64).optional(),
    enabled: z.boolean().default(true),
    timeoutMs: z.number().int().min(100).max(ASSISTANT_MODEL_TIMEOUT_MAX_MS).default(6_000),
    // Up to 32k: a FILE_WRITER writes a whole document; the gate stays at 64.
    maxTokens: z.number().int().min(8).max(32_768).default(64),
  })
  .strict();

export const replaceAssistantModelsSchema = z
  .object({
    entries: z.array(assistantModelInputSchema).max(10),
  })
  .strict();

export type ReplaceAssistantModelsDto = z.infer<typeof replaceAssistantModelsSchema>;
export type AssistantModelInputDto = z.infer<typeof assistantModelInputSchema>;
