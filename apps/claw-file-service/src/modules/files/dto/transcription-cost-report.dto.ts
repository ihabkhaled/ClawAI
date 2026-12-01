import { z } from 'zod';
import {
  TRANSCRIPTION_COST_REPORT_DEFAULT_DAYS,
  TRANSCRIPTION_COST_REPORT_MAX_DAYS,
} from '../constants/transcription-cost-report.constants';

export const transcriptionCostReportQuerySchema = z
  .object({
    days: z.coerce
      .number()
      .int()
      .min(1)
      .max(TRANSCRIPTION_COST_REPORT_MAX_DAYS)
      .default(TRANSCRIPTION_COST_REPORT_DEFAULT_DAYS),
  })
  .strict();

export type TranscriptionCostReportQueryDto = z.infer<typeof transcriptionCostReportQuerySchema>;
