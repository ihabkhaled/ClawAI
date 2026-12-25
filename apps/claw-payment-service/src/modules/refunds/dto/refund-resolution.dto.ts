import { z } from 'zod';

import { RefundResolutionOutcome } from '../enums/refund-resolution-outcome.enum';

export const refundResolutionSchema = z
  .object({
    outcome: z.enum(RefundResolutionOutcome),
    providerReference: z.string().trim().min(3).max(128).optional(),
    note: z.string().trim().min(4).max(500),
  })
  .strict()
  .refine(
    (value) =>
      value.outcome !== RefundResolutionOutcome.REFUNDED || value.providerReference !== undefined,
    { path: ['providerReference'], message: 'required for a refunded outcome' },
  );

export type RefundResolutionDto = z.infer<typeof refundResolutionSchema>;
