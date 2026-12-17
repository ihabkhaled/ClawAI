import { z } from 'zod';

import { DeepResearchAvailability } from '../enums/deep-research-availability.enum';
import {
  MONTHLY_BUDGET_MICRO_USD_MAX,
  PLAN_SLUG_PATTERN,
} from '../../governance/constants/research-governance.constants';
import {
  DEEP_JOB_CONCURRENCY_CEILING,
  DEEP_JOB_DAILY_CEILING,
  DEEP_JOB_MINUTES_CEILING,
  DEEP_JOB_MINUTES_MIN,
  DEEP_JOB_MONTHLY_PER_PLAN_CEILING,
  DEEP_JOB_PAGES_CEILING,
  DEEP_JOB_PAGES_MIN,
  DEEP_JOB_PER_USER_CEILING,
  DEEP_JOB_QUERIES_CEILING,
  DEEP_JOB_QUERIES_MIN,
  DEEP_JOB_QUEUE_CEILING,
  DEEP_JOB_SEARCH_INTERVAL_MAX_MS,
  DEEP_JOB_SEARCH_INTERVAL_MIN_MS,
} from '../constants/deep-research.constants';

const bounded = (min: number, max: number): z.ZodNumber => z.number().int().min(min).max(max);

const money = z.number().int().min(0).max(MONTHLY_BUDGET_MICRO_USD_MAX).nullable();

/** `PATCH /research/deep/admin`: any subset, every number inside its code ceiling. */
export const updateDeepSettingsSchema = z
  .object({
    /** The old on/off flag: true = Everyone, false = Off. Ignored when `availability` is sent. */
    enabled: z.boolean(),
    availability: z.nativeEnum(DeepResearchAvailability),
    maxConcurrentJobs: bounded(1, DEEP_JOB_CONCURRENCY_CEILING),
    maxQueuedJobs: bounded(1, DEEP_JOB_QUEUE_CEILING),
    maxActiveJobsPerUser: bounded(1, DEEP_JOB_PER_USER_CEILING),
    platformJobsPerDay: bounded(0, DEEP_JOB_DAILY_CEILING),
    platformMonthlyBudgetMicroUsd: money,
    maxQueriesPerJob: bounded(DEEP_JOB_QUERIES_MIN, DEEP_JOB_QUERIES_CEILING),
    maxPagesPerJob: bounded(DEEP_JOB_PAGES_MIN, DEEP_JOB_PAGES_CEILING),
    maxMinutesPerJob: bounded(DEEP_JOB_MINUTES_MIN, DEEP_JOB_MINUTES_CEILING),
    searchIntervalMs: bounded(DEEP_JOB_SEARCH_INTERVAL_MIN_MS, DEEP_JOB_SEARCH_INTERVAL_MAX_MS),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to change' });

export type UpdateDeepSettingsDto = z.infer<typeof updateDeepSettingsSchema>;

/** Any plan may have a bounds row, Free included: auth-service decides who may start (ADR-307). */
export const deepPlanSlugSchema = z.string().regex(PLAN_SLUG_PATTERN);

export const upsertDeepPlanSchema = z
  .object({
    /** Retired and no longer on the screen: accepted so an old client still works, and the stored value is kept when it is left out. */
    monthlyJobs: bounded(0, DEEP_JOB_MONTHLY_PER_PLAN_CEILING).optional(),
    maxQueries: bounded(DEEP_JOB_QUERIES_MIN, DEEP_JOB_QUERIES_CEILING),
    maxPages: bounded(DEEP_JOB_PAGES_MIN, DEEP_JOB_PAGES_CEILING),
    maxMinutes: bounded(DEEP_JOB_MINUTES_MIN, DEEP_JOB_MINUTES_CEILING),
    maxCostMicroUsd: money,
  })
  .strict();

export type UpsertDeepPlanDto = z.infer<typeof upsertDeepPlanSchema>;
