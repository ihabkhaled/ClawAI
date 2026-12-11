import { z } from 'zod';

import { DeepJobReportStatus } from '../enums/deep-job-report-status.enum';

/** The model's reply, read leniently: one bad part is dropped, not the whole report. */
export const reportReplySchema = z.object({ sections: z.array(z.unknown()) });
export const reportReplySectionSchema = z.object({
  heading: z.string(),
  paragraphs: z.array(z.unknown()),
});
export const reportReplyParagraphSchema = z.object({
  text: z.string(),
  sources: z.array(z.unknown()),
});

const storedParagraphSchema = z.object({ text: z.string(), sources: z.array(z.number()) });

export const storedReportSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal(DeepJobReportStatus.WRITING) }),
  z.object({ status: z.literal(DeepJobReportStatus.UNAVAILABLE) }),
  z.object({
    status: z.literal(DeepJobReportStatus.READY),
    model: z.string(),
    generatedAt: z.string(),
    sections: z.array(
      z.object({ heading: z.string(), paragraphs: z.array(storedParagraphSchema) }),
    ),
    sources: z.array(z.object({ index: z.number(), title: z.string(), url: z.string() })),
  }),
]);
