import { RESEARCH_DEPTH_BUDGETS } from '../../../common/constants/research-engine.constants';
import { CLAIM_MODEL_DEFAULT_DAILY_CAP_MICRO_USD } from '../../validation/constants/claim-model.constants';
import { NO_UNIT_COSTS, SAFE_MAX_DEPTH } from '../constants/research-governance.constants';
import { levelBudgetsSchema, unitCostsSchema } from '../dto/update-research-governance.dto';
import type { ResearchGovernanceConfig, ResearchPlanLimit } from '../../../generated/prisma';
import type {
  GovernanceSettings,
  LevelBudget,
  PlanLimit,
} from '../types/research-governance.types';

export const defaultLevelBudgets = (): LevelBudget[] =>
  RESEARCH_DEPTH_BUDGETS.map((budget) => ({ queries: budget.queries, pages: budget.fetchTopN }));

/** The settings every install starts with, and what is used while the row cannot be read. */
export const defaultGovernanceSettings = (): GovernanceSettings => ({
  level5Enabled: false,
  mediaTranscriptionEnabled: true,
  platformContentEnabled: true,
  fallbackMaxDepth: SAFE_MAX_DEPTH,
  levelBudgets: defaultLevelBudgets(),
  unitCosts: NO_UNIT_COSTS,
  claimCheckDailyCapMicroUsd: CLAIM_MODEL_DEFAULT_DAILY_CAP_MICRO_USD,
  updatedBy: null,
  updatedAt: null,
});

/** A stored JSON value that no longer fits the bounds is ignored, never trusted. */
export const toGovernanceSettings = (row: ResearchGovernanceConfig | null): GovernanceSettings => {
  const defaults = defaultGovernanceSettings();
  if (row === null) {
    return defaults;
  }
  const budgets = levelBudgetsSchema.safeParse(row.levelBudgets);
  const prices = unitCostsSchema.safeParse(row.unitCosts);
  return {
    level5Enabled: row.level5Enabled,
    mediaTranscriptionEnabled: row.mediaTranscriptionEnabled,
    platformContentEnabled: row.platformContentEnabled,
    fallbackMaxDepth: Math.min(row.fallbackMaxDepth, SAFE_MAX_DEPTH),
    levelBudgets: budgets.success ? budgets.data : defaults.levelBudgets,
    unitCosts: prices.success
      ? { ...prices.data, search: { ...prices.data.search } as Record<string, number> }
      : defaults.unitCosts,
    claimCheckDailyCapMicroUsd: row.claimCheckDailyCapMicroUsd,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  };
};

export const toPlanLimit = (row: ResearchPlanLimit): PlanLimit => ({
  planSlug: row.planSlug,
  maxDepth: row.maxDepth,
  monthlyDeepRuns: row.monthlyDeepRuns,
  monthlyMediaMinutes: row.monthlyMediaMinutes,
  monthlyBudgetMicroUsd:
    row.monthlyBudgetMicroUsd === null ? null : Number(row.monthlyBudgetMicroUsd),
});
