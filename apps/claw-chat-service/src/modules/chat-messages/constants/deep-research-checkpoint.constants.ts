import { z } from 'zod';

/** The shape of the finished sections kept in Redis while a report is written. */
export const DEEP_RESEARCH_CHECKPOINT_SCHEMA = z.object({
  parts: z.array(z.object({ title: z.string(), markdown: z.string() })).min(1),
  plans: z.array(
    z.object({
      title: z.string(),
      question: z.string(),
      packed: z.object({ included: z.array(z.number()), leftOut: z.array(z.number()) }),
    }),
  ),
});
