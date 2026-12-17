import { z } from 'zod';

import {
  ResearchJobBilling,
  ResearchJobOrigin,
  ResearchJobStatus,
} from '../../../generated/prisma';
import {
  DEEP_JOB_DEFAULT_PAGE_SIZE,
  DEEP_JOB_LANGUAGE_FILTER_MAX_CHARS,
  DEEP_JOB_LIST_MAX_PAGE,
  DEEP_JOB_PAGE_SIZES,
  DEEP_JOB_SEARCH_MAX_CHARS,
  DEEP_JOB_SORT_KEYS,
} from '../constants/deep-job-list.constants';

const optionalText = (max: number): z.ZodType<string | undefined, string | undefined> =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value));

const flag = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

const dayOrInstant = z
  .string()
  .trim()
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'must be a date')
  .transform((value) => new Date(value))
  .optional();

/** `GET /research/deep/jobs`. Every field is optional; an unknown key is refused. */
export const listDeepJobsSchema = z
  .object({
    page: z.coerce.number().int().min(1).max(DEEP_JOB_LIST_MAX_PAGE).default(1),
    limit: z.coerce
      .number()
      .int()
      .refine((value) => (DEEP_JOB_PAGE_SIZES as readonly number[]).includes(value), {
        message: `limit must be one of ${DEEP_JOB_PAGE_SIZES.join(', ')}`,
      })
      .default(DEEP_JOB_DEFAULT_PAGE_SIZE),
    sort: z.enum(DEEP_JOB_SORT_KEYS).optional(),
    order: z.enum(['asc', 'desc']).default('desc'),
    q: optionalText(DEEP_JOB_SEARCH_MAX_CHARS),
    status: z.nativeEnum(ResearchJobStatus).optional(),
    origin: z.nativeEnum(ResearchJobOrigin).optional(),
    billing: z.nativeEnum(ResearchJobBilling).optional(),
    language: optionalText(DEEP_JOB_LANGUAGE_FILTER_MAX_CHARS),
    from: dayOrInstant,
    to: dayOrInstant,
    hasReport: flag,
  })
  .strict();

export type ListDeepJobsDto = z.infer<typeof listDeepJobsSchema>;
