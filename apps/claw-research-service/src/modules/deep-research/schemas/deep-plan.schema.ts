import { z } from 'zod';

/*
 * The planner may answer with plain words in these fields and nothing else; any other field is dropped. The lists
 * are arrays of unknown so ONE bad entry is skipped without throwing the whole answer away.
 */
export const planReplySchema = z.object({
  reportLanguage: z.string().max(40).optional(),
  subQuestions: z.array(z.unknown()).max(200).optional(),
  countries: z.array(z.unknown()).max(200).optional(),
  languages: z.array(z.unknown()).max(200).optional(),
  queries: z.array(z.unknown()).max(1000).optional(),
  // A bad value here drops the date hint, never the plan.
  recency: z.enum(['day', 'week', 'month', 'year', 'all']).optional().catch(undefined),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .optional()
    .catch(undefined),
});

export const planQuerySchema = z.object({
  q: z.string().max(2000),
  lang: z.string().max(40).optional(),
  country: z.string().max(40).optional(),
  type: z.string().max(40).optional(),
  sub: z.number().int().min(1).max(1000).optional(),
});

export const gapReplySchema = z.object({ queries: z.array(z.unknown()).max(200).optional() });
