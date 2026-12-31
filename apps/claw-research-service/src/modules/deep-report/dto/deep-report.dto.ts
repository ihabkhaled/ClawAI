import { DEEP_RESEARCH_REPORT_CHARS_CEILING, Locale } from '@claw/shared-types';
import { z } from 'zod';

/** `PUT research/deep/jobs/:id/report`. The longest text is checked by the service against the registry setting. */
export const saveReportSchema = z
  .object({
    markdown: z.string().trim().min(1).max(DEEP_RESEARCH_REPORT_CHARS_CEILING),
    baseRevision: z.number().int().min(0),
  })
  .strict();
export type SaveReportDto = z.infer<typeof saveReportSchema>;

export const reportLocaleSchema = z.nativeEnum(Locale);

export const translateReportSchema = z.object({ locale: reportLocaleSchema }).strict();
export type TranslateReportDto = z.infer<typeof translateReportSchema>;

/** The token travels in the body, never in a URL. */
export const sharedTranslationSchema = z
  .object({ token: z.string().max(200), locale: reportLocaleSchema })
  .strict();
export type SharedTranslationDto = z.infer<typeof sharedTranslationSchema>;

export const reportRevisionSchema = z.coerce.number().int().min(0).max(100_000);
