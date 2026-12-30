import { DeepResearchPriceLineKey, DeepResearchReportCallOutcome } from '@claw/shared-types';
import { z } from 'zod';

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);
const operationIdSchema = z.string().regex(/^[A-Za-z0-9:._-]{1,120}$/u);
const tokens = z.number().int().min(0).max(100_000_000);
const modelFields = {
  provider: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(256),
};

/** `POST internal/research/deep/jobs/:id/report-funding`. */
export const deepReportFundingSchema = z
  .object({ userId: idSchema, models: z.array(z.object(modelFields).strict()).max(20) })
  .strict();
export type DeepReportFundingDto = z.infer<typeof deepReportFundingSchema>;

/** `POST internal/research/deep/jobs/:id/report-calls`. Facts only: this service works out every amount. */
export const deepReportCallOpenSchema = z
  .object({
    userId: idSchema,
    operationId: operationIdSchema,
    ...modelFields,
    promptTokens: tokens,
    maxOutputTokens: tokens.min(1),
    minOutputTokens: tokens.min(1),
    /** Set for the second review: it is paid from that option's own line, not from the report's money. */
    lineKey: z.literal(DeepResearchPriceLineKey.SECOND_REVIEW).optional(),
  })
  .strict();
export type DeepReportCallOpenDto = z.infer<typeof deepReportCallOpenSchema>;

const usageSchema = z
  .object({
    inputTokens: tokens,
    cachedInputTokens: tokens,
    cacheWriteInputTokens: tokens,
    outputTokens: tokens,
  })
  .strict();

/** `POST internal/research/deep/jobs/:id/report-calls/result`. */
export const deepReportCallResultSchema = z
  .object({
    userId: idSchema,
    grantId: idSchema.optional(),
    operationId: operationIdSchema.optional(),
    outcome: z.nativeEnum(DeepResearchReportCallOutcome),
    usage: usageSchema.optional(),
  })
  .strict()
  .refine(
    ({ outcome, usage }) =>
      outcome !== DeepResearchReportCallOutcome.ANSWERED || usage !== undefined,
    { message: 'an answered call names its tokens', path: ['usage'] },
  )
  .refine(({ grantId, operationId }) => (grantId === undefined) !== (operationId === undefined), {
    message: 'an end names a grant or an operation',
    path: ['grantId'],
  })
  .refine(
    ({ operationId, outcome }) =>
      operationId === undefined || outcome === DeepResearchReportCallOutcome.NOT_SENT,
    { message: 'only a call that was not sent is named by its operation', path: ['operationId'] },
  );
export type DeepReportCallResultDto = z.infer<typeof deepReportCallResultSchema>;

/** False when the call was already booked: a repeat changes nothing. */
export type DeepReportCallBooking = { booked: boolean };
