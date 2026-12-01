import { z } from 'zod';

import { RESEARCH_THREAD_ID_MAX_LENGTH } from '../../../common/constants/research-engine.constants';
import {
  DEEP_JOB_MAX_QUESTIONS,
  DEEP_JOB_MINUTES_CEILING,
  DEEP_JOB_MINUTES_MIN,
  DEEP_JOB_PAGES_CEILING,
  DEEP_JOB_PAGES_MIN,
  DEEP_JOB_QUERIES_CEILING,
  DEEP_JOB_QUERIES_MIN,
  DEEP_JOB_QUESTION_MAX_CHARS,
  DEEP_JOB_QUESTION_MIN_CHARS,
  DEEP_JOB_TOPIC_MAX_CHARS,
  DEEP_JOB_TOPIC_MIN_CHARS,
} from '../constants/deep-research.constants';

const threadIdSchema = z.string().min(1).max(RESEARCH_THREAD_ID_MAX_LENGTH);

/** `POST /research/deep/jobs`. The caller may only lower its caps, and must accept the usage. */
export const startDeepJobSchema = z
  .object({
    topic: z.string().trim().min(DEEP_JOB_TOPIC_MIN_CHARS).max(DEEP_JOB_TOPIC_MAX_CHARS),
    questions: z
      .array(z.string().trim().min(DEEP_JOB_QUESTION_MIN_CHARS).max(DEEP_JOB_QUESTION_MAX_CHARS))
      .max(DEEP_JOB_MAX_QUESTIONS)
      .optional(),
    maxQueries: z.number().int().min(DEEP_JOB_QUERIES_MIN).max(DEEP_JOB_QUERIES_CEILING).optional(),
    maxPages: z.number().int().min(DEEP_JOB_PAGES_MIN).max(DEEP_JOB_PAGES_CEILING).optional(),
    maxMinutes: z.number().int().min(DEEP_JOB_MINUTES_MIN).max(DEEP_JOB_MINUTES_CEILING).optional(),
    threadId: threadIdSchema.optional(),
    /** The user saw that the job uses their web search and page read allowance. */
    acknowledgeUsage: z.literal(true),
  })
  .strict();

export type StartDeepJobDto = z.infer<typeof startDeepJobSchema>;

export const attachDeepJobSchema = z.object({ threadId: threadIdSchema }).strict();

export type AttachDeepJobDto = z.infer<typeof attachDeepJobSchema>;

export const deepJobIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u);
