import { z } from 'zod';

import { BRIEF_LOCAL_QUERIES_MAX, BRIEF_QUERIES_MAX } from '../constants/article-brief.constants';

/** The planner's reply: long items are trimmed by the caller, never refused for length. */
export const articleBriefSchema = z.object({
  subject: z.string().trim().min(3).max(1_000),
  researchQueries: z
    .array(z.string())
    .max(BRIEF_QUERIES_MAX * 3)
    .default([]),
  // Lenient: a badly formed entry is dropped by the caller, never the whole reply.
  localQueries: z
    .array(
      z.object({
        query: z.string().catch(''),
        lang: z.string().catch(''),
        country: z.string().catch(''),
      }),
    )
    .max(BRIEF_LOCAL_QUERIES_MAX * 3)
    .catch([])
    .default([]),
});

/** A search in one language, aimed at one country when the story has one. */
export type ResearchLocale = { language: string; country?: string };
export type LocalResearchQuery = ResearchLocale & { query: string };

/** What research is about: the subject the planner derived and the queries it proposed. */
export type ArticleBrief = {
  subject: string;
  researchQueries: string[];
  localQueries?: LocalResearchQuery[];
};
