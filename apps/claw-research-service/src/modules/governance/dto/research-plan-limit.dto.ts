import { z } from 'zod';

import {
  LEVEL_FIVE,
  MONTHLY_BUDGET_MICRO_USD_MAX,
  MONTHLY_DEEP_RUNS_MAX,
  PLAN_MIN_DEPTH,
  PLAN_SLUG_PATTERN,
} from '../constants/research-governance.constants';

export const researchPlanSlugSchema = z.string().regex(PLAN_SLUG_PATTERN);

export const upsertResearchPlanLimitSchema = z
  .object({
    maxDepth: z.number().int().min(PLAN_MIN_DEPTH).max(LEVEL_FIVE),
    monthlyDeepRuns: z.number().int().min(0).max(MONTHLY_DEEP_RUNS_MAX),
    monthlyBudgetMicroUsd: z.number().int().min(0).max(MONTHLY_BUDGET_MICRO_USD_MAX).nullable(),
  })
  .strict();

export type UpsertResearchPlanLimitDto = z.infer<typeof upsertResearchPlanLimitSchema>;
