import { z } from 'zod';

import { INTERNAL_GENERATE_CALLER_SETTLED_SURFACES } from '../constants/internal-generate.constants';
import { InternalGenerateSettlementVerdict } from '../enums/internal-generate-settlement-verdict.enum';
import { PaygSurface } from '@claw/shared-types';

const tokenCount = z.number().int().min(0).max(100_000_000);

/**
 * `POST internal/chat/generate/settle` (ADR-250): the verdict on a hold `generate` left open, with
 * the ticket `generate` answered. Service token only. No amount is accepted: auth prices the usage
 * and never charges more than the hold, and settles one hold once.
 */
export const internalGenerateSettleSchema = z
  .object({
    userId: z.string().min(1).max(64),
    requestId: z.string().min(1).max(200),
    surface: z
      .nativeEnum(PaygSurface)
      .refine((surface) => INTERNAL_GENERATE_CALLER_SETTLED_SURFACES.includes(surface)),
    provider: z.string().min(1).max(100),
    model: z.string().min(1).max(200),
    verdict: z.nativeEnum(InternalGenerateSettlementVerdict),
    settlement: z
      .object({
        /** Null for a call auth did not meter. */
        reservationId: z.string().uuid().nullable(),
        usage: z
          .object({
            promptTokens: tokenCount,
            completionTokens: tokenCount,
            cachedPromptTokens: tokenCount,
            cacheCreationPromptTokens: tokenCount.optional(),
            audioPromptTokens: tokenCount.optional(),
            cachedAudioPromptTokens: tokenCount.optional(),
            reasoningTokens: tokenCount,
          })
          .strict(),
        toolCalls: z.number().int().min(0).max(1000),
      })
      .strict(),
  })
  .strict();

export type InternalGenerateSettleDto = z.infer<typeof internalGenerateSettleSchema>;
