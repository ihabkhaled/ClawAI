import { DeepResearchReportOutcome } from '@claw/shared-types';
import { z } from 'zod';

import { deepJobIdSchema } from './deep-job.dto';

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);

/** `GET internal/research/deep/jobs/:id/evidence?userId=`. */
export const deepEvidenceQuerySchema = z.object({ userId: idSchema }).strict();
export type DeepEvidenceQueryDto = z.infer<typeof deepEvidenceQuerySchema>;

/**
 * `POST internal/research/deep/jobs/:id/report`. The field is `outcome` (the shared type wins over the first
 * contract draft's `status`). Text limits are checked again by the service against the registry setting.
 */
export const deepReportWritebackSchema = z
  .object({
    userId: idSchema,
    outcome: z.nativeEnum(DeepResearchReportOutcome),
    markdown: z.string().max(5_000_000).optional(),
    provider: z.string().trim().min(1).max(100).optional(),
    model: z.string().trim().min(1).max(200).optional(),
    wordCount: z.number().int().min(0).max(5_000_000).optional(),
    partial: z.boolean().optional(),
  })
  .strict();
export type DeepReportWritebackDto = z.infer<typeof deepReportWritebackSchema>;

/** `POST internal/research/deep/jobs/:id/writing`: the report writer is still working. */
export const deepWriterProgressSchema = z.object({ userId: idSchema }).strict();
export type DeepWriterProgressDto = z.infer<typeof deepWriterProgressSchema>;

export { deepJobIdSchema };

export type DeepReportWritebackAnswer = {
  jobId: string;
  status: string;
  /** False when the answer was already in: the first report wins and a repeat changes nothing. */
  applied: boolean;
};
