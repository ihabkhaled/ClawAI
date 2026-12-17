import { z } from 'zod';

import { PLAN_SLUG_PATTERN } from '../../governance/constants/research-governance.constants';
import { ResearchJobStatus } from '../../../generated/prisma';
import {
  DEEP_ADMIN_DEFAULT_PAGE_SIZE,
  DEEP_ADMIN_MAX_PAGE,
  DEEP_ADMIN_PAGE_SIZES,
  DEEP_ADMIN_SEARCH_MAX_CHARS,
  DEEP_DASHBOARD_DEFAULT_DAYS,
  DEEP_DASHBOARD_WINDOW_DAYS,
} from '../constants/deep-dashboard.constants';

const instant = z
  .string()
  .trim()
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'must be a date')
  .transform((value) => new Date(value))
  .optional();

const optionalText = (max: number): z.ZodType<string | undefined, string | undefined> =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value === undefined || value === '' ? undefined : value));

/** `GET /research/deep/admin/dashboard`: how many days to look back, from an allow-list. */
export const deepDashboardQuerySchema = z
  .object({
    days: z.coerce
      .number()
      .int()
      .refine((value) => (DEEP_DASHBOARD_WINDOW_DAYS as readonly number[]).includes(value), {
        message: `days must be one of ${DEEP_DASHBOARD_WINDOW_DAYS.join(', ')}`,
      })
      .default(DEEP_DASHBOARD_DEFAULT_DAYS),
  })
  .strict();

export type DeepDashboardQueryDto = z.infer<typeof deepDashboardQuerySchema>;

/** `GET /research/deep/admin/jobs`. Every field optional; an unknown key is refused. */
export const deepAdminJobsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(DEEP_ADMIN_MAX_PAGE).default(1),
    limit: z.coerce
      .number()
      .int()
      .refine((value) => (DEEP_ADMIN_PAGE_SIZES as readonly number[]).includes(value), {
        message: `limit must be one of ${DEEP_ADMIN_PAGE_SIZES.join(', ')}`,
      })
      .default(DEEP_ADMIN_DEFAULT_PAGE_SIZE),
    q: optionalText(DEEP_ADMIN_SEARCH_MAX_CHARS),
    status: z.nativeEnum(ResearchJobStatus).optional(),
    plan: z.string().trim().regex(PLAN_SLUG_PATTERN).optional(),
    from: instant,
    to: instant,
  })
  .strict();

export type DeepAdminJobsQueryDto = z.infer<typeof deepAdminJobsQuerySchema>;
