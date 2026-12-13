import { z } from 'zod';

/** `POST highlights/jobs/:id/maybes/:candidateId/pick`: a higher approved maximum is optional. */
export const highlightPickMaybeBodySchema = z
  .strictObject({
    approvedMaxMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  })
  .default({});
