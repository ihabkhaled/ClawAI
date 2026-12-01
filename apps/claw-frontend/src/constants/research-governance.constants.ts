import { ResearchProviderKind } from '@/enums/research-provider-kind.enum';

/** Mirrors research-service's bounds; the service is the one that enforces them. */
export const RESEARCH_DEPTH_LEVELS: readonly number[] = [0, 1, 2, 3, 4, 5];
export const RESEARCH_PLAN_DEPTHS: readonly number[] = [1, 2, 3, 4, 5];
export const RESEARCH_FALLBACK_DEPTHS: readonly number[] = [1, 2, 3];
export const RESEARCH_LEVEL_QUERIES_MIN = 1;
export const RESEARCH_LEVEL_QUERIES_MAX = 14;
export const RESEARCH_LEVEL_PAGES_MIN = 8;
export const RESEARCH_LEVEL_PAGES_MAX = 20;
export const RESEARCH_DEEP_RUNS_MAX = 10_000;
export const RESEARCH_MEDIA_MINUTES_MAX = 10_000;
export const RESEARCH_UNIT_PRICE_MAX_USD = 10;
/** research-service accepts 100 USD a day at most for the source comparison (ADR-252). */
export const RESEARCH_CLAIM_CHECK_MAX_USD = 100;
export const RESEARCH_BUDGET_MAX_USD = 1_000_000;
/** A new plan row starts closed to deep research. */
export const RESEARCH_NEW_PLAN_LIMIT = {
  maxDepth: 3,
  monthlyDeepRuns: 0,
  monthlyBudgetMicroUsd: null,
  monthlyMediaMinutes: 0,
} as const;

export const RESEARCH_PRICED_PROVIDER_KINDS: readonly ResearchProviderKind[] =
  Object.values(ResearchProviderKind);

export const RESEARCH_COST_WINDOWS: readonly number[] = [1, 7, 30, 90, 365];
export const RESEARCH_COST_DEFAULT_DAYS = 30;
export const RESEARCH_COST_ROW_LIMIT = 50;
export const MICRO_USD_PER_USD = 1_000_000;
export const RESEARCH_GOVERNANCE_STALE_MS = 30_000;
export const RESEARCH_HEALTH_REFETCH_MS = 60_000;

export const RESEARCH_GOVERNANCE_INVALID_KEY = 'researchGovernance.errors.invalid';
export const RESEARCH_GOVERNANCE_SAVE_FAILED_KEY = 'researchGovernance.errors.saveFailed';
export const RESEARCH_GOVERNANCE_BAD_REQUEST_STATUS = 400;

/** A desktop table that reads as cards on a touch screen. */
export const RESEARCH_GOVERNANCE_CELL_CLASS =
  'touch:flex touch:items-center touch:justify-between touch:gap-3 touch:before:text-muted-foreground touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2 align-middle';
export const RESEARCH_GOVERNANCE_ROW_CLASS = 'touch:block touch:rounded touch:border border-t';
