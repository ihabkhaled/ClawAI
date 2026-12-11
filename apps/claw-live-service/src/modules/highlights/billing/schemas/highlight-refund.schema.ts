import { z } from 'zod';

import { HighlightSpendKind } from '../../../../generated/prisma';

/** `highlight_job_refunds.holds`, written by the database when the job failed. */
export const highlightRefundHoldsSchema = z.array(
  z.object({ kind: z.enum(HighlightSpendKind), reservationKey: z.string().min(1).max(200) }),
);

/** auth-service `internal/credit/job-refund` 200 body. */
export const highlightAuthRefundReplySchema = z.object({
  pending: z.boolean(),
  refundedMicroUsd: z.number().int().min(0),
});
