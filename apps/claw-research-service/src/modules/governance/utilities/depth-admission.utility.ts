import {
  BUDGET_SPENT_DEPTH,
  DEEP_MIN_DEPTH,
  LEVEL_FIVE,
  SAFE_MAX_DEPTH,
} from '../constants/research-governance.constants';
import { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';
import type {
  DepthCapConfig,
  DepthDecision,
  MonthlyUsage,
  PlanDepthFacts,
  PlanLimit,
} from '../types/research-governance.types';

/** `depth` kept when it fits under `cap`, otherwise the cap and the reason. */
const capped = (depth: number, cap: number, reason: ResearchDepthLimitReason): DepthDecision =>
  depth <= cap ? { depth, reason: null } : { depth: cap, reason };

/**
 * The cap before any monthly bound: the plan's row, else the fallback (never a
 * deep level without a readable row). Level 5 additionally needs the platform
 * switch, which binds admins too. An admin has no plan cap.
 */
export const decideDepthCap = (
  requested: number,
  facts: PlanDepthFacts,
  config: DepthCapConfig,
): DepthDecision => {
  const fallback = Math.min(config.fallbackMaxDepth, SAFE_MAX_DEPTH);
  if (!facts.readable) {
    return capped(requested, fallback, ResearchDepthLimitReason.PLAN_UNREADABLE);
  }
  const planCap = facts.isAdmin ? LEVEL_FIVE : (facts.limit?.maxDepth ?? fallback);
  const decision = capped(requested, planCap, ResearchDepthLimitReason.PLAN_CAP);
  return decision.depth >= LEVEL_FIVE && !config.level5Enabled
    ? { depth: LEVEL_FIVE - 1, reason: ResearchDepthLimitReason.LEVEL_FIVE_OFF }
    : decision;
};

/**
 * The monthly bounds, asked with the user's usage while the ledger is locked:
 * a spent money budget leaves a quick lookup; a deep level needs one of the
 * plan's deep runs and room for its upper estimate beside what is already held.
 */
export const decideWithUsage = (
  depth: number,
  limit: PlanLimit | null,
  usage: MonthlyUsage,
  worstCaseMicroUsd: number,
): DepthDecision => {
  const budget = limit?.monthlyBudgetMicroUsd ?? null;
  if (budget !== null && usage.spentMicroUsd >= budget) {
    return capped(depth, BUDGET_SPENT_DEPTH, ResearchDepthLimitReason.BUDGET_USED);
  }
  if (depth < DEEP_MIN_DEPTH) {
    return { depth, reason: null };
  }
  if (usage.deepRuns >= (limit?.monthlyDeepRuns ?? 0)) {
    return { depth: SAFE_MAX_DEPTH, reason: ResearchDepthLimitReason.DEEP_RUNS_USED };
  }
  const committed = usage.spentMicroUsd + usage.heldMicroUsd + worstCaseMicroUsd;
  return budget !== null && committed > budget
    ? { depth: SAFE_MAX_DEPTH, reason: ResearchDepthLimitReason.BUDGET_USED }
    : { depth, reason: null };
};
