import { Locale } from '@claw/shared-types';
import { z } from 'zod';

/** `PUT research/deep/jobs/:id/report`. The longest text is checked by the service against the registry setting. */
export const saveReportSchema = z
  .object({
    markdown: z.string().trim().min(1).max(2_000_000),
    baseRevision: z.number().int().min(0),
  })
  .strict();
export type SaveReportDto = z.infer<typeof saveReportSchema>;

export const reportLocaleSchema = z.nativeEnum(Locale);

export const translateReportSchema = z.object({ locale: reportLocaleSchema }).strict();
export type TranslateReportDto = z.infer<typeof translateReportSchema>;

export const reportRevisionSchema = z.coerce.number().int().min(0).max(100_000);
