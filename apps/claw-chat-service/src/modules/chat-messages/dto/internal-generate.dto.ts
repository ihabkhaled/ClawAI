import { PaygSurface } from '@claw/shared-types';
import { z } from 'zod';

import {
  INTERNAL_GENERATE_CALLER_SETTLED_SURFACES,
  INTERNAL_GENERATE_IMAGE_SURFACES,
  INTERNAL_GENERATE_MAX_IMAGE_BASE64_CHARS,
  INTERNAL_GENERATE_MAX_IMAGES,
  INTERNAL_GENERATE_PLATFORM_PAID_SURFACES,
  INTERNAL_GENERATE_REQUEST_ID_SURFACES,
} from '../constants/internal-generate.constants';
import { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import { internalGenerateImagesViolation } from '../utilities/internal-generate-images.utility';

/**
 * `userId` and `surface` are REQUIRED, and callers that omit them are refused
 * at the pipe rather than served an unbilled frontier completion.
 *
 * This endpoint had neither field. Workspace-service's AI actions, multi-model
 * review, chain drafting and implementation handoff all spend real provider
 * money through here, and every one of those calls was anonymous and free
 * (audit U1, U8-U10, U12). An optional `userId` would have been omitted by
 * exactly the callers that most need it, so the break is deliberate.
 */
export const internalGenerateSchema = z
  .object({
    userId: z.string().min(1).max(64),
    requestId: z.string().min(1).max(200).optional(),
    threadJobBudgetId: z.string().min(1).max(64).optional(),
    surface: z.nativeEnum(PaygSurface),
    provider: z.string().min(1).max(100),
    model: z.string().min(1).max(200),
    systemPrompt: z.string().min(1).max(10_000),
    userPrompt: z.string().min(1).max(200_000),
    maxTokens: z.number().int().positive().max(32_768).optional(),
    workflow: z.string().min(1).max(64).optional(),
    /**
     * Whether a reasoning model may think before it answers. Absent means no:
     * on Ollama the output budget covers thinking AND the answer, so a model
     * left to think can spend the whole budget reasoning and return an empty
     * answer (kimi, 2026-10-13). Ignored by providers with no such switch.
     */
    thinking: z.boolean().optional(),
    /**
     * ClawAI pays this call (a Free Highlight job): the user's token quota is neither checked nor
     * counted and no credit is held. Only this service-token route accepts it; no user DTO has it.
     * Only `true` is a value: leave it out for a call the user pays.
     */
    platformPaid: z.literal(true).optional(),
    /** The caller charges or releases the hold itself, after reading the reply (ADR-250). */
    settlement: z.nativeEnum(InternalGenerateSettlement).optional(),
    /** JPEG frames or contact sheets for the model to look at (Highlight Studio picks only). */
    images: z
      .array(
        z
          .object({ base64: z.string().min(1).max(INTERNAL_GENERATE_MAX_IMAGE_BASE64_CHARS) })
          .strict(),
      )
      .min(1)
      .max(INTERNAL_GENERATE_MAX_IMAGES)
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.surface === PaygSurface.THREADS && (!value.requestId || !value.threadJobBudgetId)) {
      context.addIssue({
        code: 'custom',
        message: 'Threads model calls require an idempotency request and active job budget',
      });
    }
    if (INTERNAL_GENERATE_REQUEST_ID_SURFACES.includes(value.surface) && !value.requestId) {
      context.addIssue({
        code: 'custom',
        path: ['requestId'],
        message: 'This surface requires an idempotency request id',
      });
    }
    if (value.images !== undefined) {
      const violation = INTERNAL_GENERATE_IMAGE_SURFACES.includes(value.surface)
        ? internalGenerateImagesViolation(value.images)
        : 'This surface does not accept images';
      if (violation !== null) {
        context.addIssue({ code: 'custom', path: ['images'], message: violation });
      }
    }
    if (value.platformPaid === true) {
      if (!INTERNAL_GENERATE_PLATFORM_PAID_SURFACES.includes(value.surface)) {
        context.addIssue({
          code: 'custom',
          path: ['platformPaid'],
          message: 'This surface cannot be paid by the platform',
        });
      }
      if (value.maxTokens === undefined) {
        context.addIssue({
          code: 'custom',
          path: ['maxTokens'],
          message: 'A platform-paid call must state its output bound',
        });
      }
    }
    if (
      value.settlement !== undefined &&
      (value.platformPaid === true ||
        !INTERNAL_GENERATE_CALLER_SETTLED_SURFACES.includes(value.surface))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['settlement'],
        message: 'This call cannot be settled by its caller',
      });
    }
    if (value.surface !== PaygSurface.THREADS && value.threadJobBudgetId) {
      context.addIssue({
        code: 'custom',
        message: 'A Threads job budget can only be used by the Threads surface',
      });
    }
  });

export type InternalGenerateDto = z.infer<typeof internalGenerateSchema>;
