import {
  MICRO_USD_PER_USD,
  RESEARCH_BUDGET_MAX_USD,
  RESEARCH_CLAIM_CHECK_MAX_USD,
  RESEARCH_DEEP_RUNS_MAX,
  RESEARCH_GOVERNANCE_BAD_REQUEST_STATUS,
  RESEARCH_GOVERNANCE_INVALID_KEY,
  RESEARCH_GOVERNANCE_SAVE_FAILED_KEY,
  RESEARCH_LEVEL_PAGES_MAX,
  RESEARCH_LEVEL_PAGES_MIN,
  RESEARCH_MEDIA_MINUTES_MAX,
  RESEARCH_LEVEL_QUERIES_MAX,
  RESEARCH_LEVEL_QUERIES_MIN,
  RESEARCH_UNIT_PRICE_MAX_USD,
} from '@/constants/research-governance.constants';
import { ResearchCostGroupBy, ResearchThreadRefKind } from '@/enums/research-governance.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ResearchCostReport,
  ResearchCostTableRow,
  ResearchGovernanceSettings,
  ResearchLevelBudget,
  ResearchPlanDraft,
  ResearchPlanLimit,
  ResearchSettingsDraft,
  ResearchUnitCosts,
  SaveResearchPlanLimitRequest,
  UpdateResearchGovernanceRequest,
} from '@/types/research-governance.types';

/** A stored micro-USD amount as the USD text of an input box. */
export function microUsdToUsdText(microUsd: number): string {
  return String(microUsd / MICRO_USD_PER_USD);
}

/** A typed USD amount in micro-USD; null when it is not an amount inside `0..maxUsd`. */
export function usdTextToMicroUsd(text: string, maxUsd: number): number | null {
  const value = text.trim().length === 0 ? Number.NaN : Number(text);
  return Number.isFinite(value) && value >= 0 && value <= maxUsd
    ? Math.round(value * MICRO_USD_PER_USD)
    : null;
}

/** A typed whole number inside `min..max`; null otherwise (an empty box is not 0). */
export function wholeNumberInRange(text: string, min: number, max: number): number | null {
  const value = text.trim().length === 0 ? Number.NaN : Number(text);
  return Number.isInteger(value) && value >= min && value <= max ? value : null;
}

export function levelsToDraft(
  levels: readonly ResearchLevelBudget[],
): ResearchSettingsDraft['levels'] {
  return levels.map((level) => ({ queries: String(level.queries), pages: String(level.pages) }));
}

export function settingsToDraft(settings: ResearchGovernanceSettings): ResearchSettingsDraft {
  return {
    level5Enabled: settings.level5Enabled,
    ...(settings.mediaTranscriptionEnabled === undefined
      ? {}
      : { mediaTranscriptionEnabled: settings.mediaTranscriptionEnabled }),
    ...(settings.platformContentEnabled === undefined
      ? {}
      : { platformContentEnabled: settings.platformContentEnabled }),
    fallbackMaxDepth: settings.fallbackMaxDepth,
    levels: levelsToDraft(settings.levelBudgets),
    searchPrices: Object.fromEntries(
      Object.entries(settings.unitCosts.search).flatMap(([kind, price]) =>
        price === undefined ? [] : [[kind, microUsdToUsdText(price)] as const],
      ),
    ),
    platformPrice: microUsdToUsdText(settings.unitCosts.platformCall),
    fetchPrice: microUsdToUsdText(settings.unitCosts.pageFetch),
    extractPrice: microUsdToUsdText(settings.unitCosts.pageExtract),
    claimCheckDailyCap:
      settings.claimCheckDailyCapMicroUsd === undefined
        ? ''
        : microUsdToUsdText(settings.claimCheckDailyCapMicroUsd),
  };
}

/** Six depth rows where no level has less than the one before it; null when the boxes do not say that. */
function parseLevels(draft: ResearchSettingsDraft): ResearchLevelBudget[] | null {
  const rows: ResearchLevelBudget[] = [];
  for (const level of draft.levels) {
    const queries = wholeNumberInRange(
      level.queries,
      RESEARCH_LEVEL_QUERIES_MIN,
      RESEARCH_LEVEL_QUERIES_MAX,
    );
    const pages = wholeNumberInRange(
      level.pages,
      RESEARCH_LEVEL_PAGES_MIN,
      RESEARCH_LEVEL_PAGES_MAX,
    );
    const previous = rows.at(-1);
    if (queries === null || pages === null) {
      return null;
    }
    if (previous !== undefined && (queries < previous.queries || pages < previous.pages)) {
      return null;
    }
    rows.push({ queries, pages });
  }
  return rows;
}

/** An empty price box means "no price" (0); any other unreadable text is an error. */
function parsePrice(text: string | undefined): number | null {
  const trimmed = text?.trim() ?? '';
  return trimmed.length === 0 ? 0 : usdTextToMicroUsd(trimmed, RESEARCH_UNIT_PRICE_MAX_USD);
}

function parseUnitCosts(draft: ResearchSettingsDraft): ResearchUnitCosts | null {
  const entered = new Map(Object.entries(draft.searchPrices));
  // Every kind with a price box on screen: the draft holds one entry per served kind (see the prices card).
  const search = [...entered.keys()].map((kind) => [kind, parsePrice(entered.get(kind))] as const);
  const platformCall = parsePrice(draft.platformPrice);
  const pageFetch = parsePrice(draft.fetchPrice);
  const pageExtract = parsePrice(draft.extractPrice);
  if (
    search.some(([, price]) => price === null) ||
    platformCall === null ||
    pageFetch === null ||
    pageExtract === null
  ) {
    return null;
  }
  return {
    search: Object.fromEntries(
      search.flatMap(([kind, price]) =>
        price === null || price === 0 ? [] : [[kind, price] as const],
      ),
    ),
    platformCall,
    pageFetch,
    pageExtract,
  };
}

/** The PATCH body of the settings form; null when a box holds a value the service would refuse. */
export function draftToSettingsRequest(
  draft: ResearchSettingsDraft,
): UpdateResearchGovernanceRequest | null {
  const levelBudgets = parseLevels(draft);
  const unitCosts = parseUnitCosts(draft);
  const capText = draft.claimCheckDailyCap.trim();
  const cap =
    capText.length === 0 ? undefined : usdTextToMicroUsd(capText, RESEARCH_CLAIM_CHECK_MAX_USD);
  return levelBudgets === null || unitCosts === null || cap === null
    ? null
    : {
        level5Enabled: draft.level5Enabled,
        fallbackMaxDepth: draft.fallbackMaxDepth,
        levelBudgets,
        unitCosts,
        ...(cap === undefined ? {} : { claimCheckDailyCapMicroUsd: cap }),
        ...(draft.mediaTranscriptionEnabled === undefined
          ? {}
          : { mediaTranscriptionEnabled: draft.mediaTranscriptionEnabled }),
        ...(draft.platformContentEnabled === undefined
          ? {}
          : { platformContentEnabled: draft.platformContentEnabled }),
      };
}

export function planToDraft(plan: SaveResearchPlanLimitRequest): ResearchPlanDraft {
  return {
    maxDepth: plan.maxDepth,
    deepRuns: String(plan.monthlyDeepRuns),
    budget:
      plan.monthlyBudgetMicroUsd === null ? '' : microUsdToUsdText(plan.monthlyBudgetMicroUsd),
    ...(plan.monthlyMediaMinutes === undefined
      ? {}
      : { mediaMinutes: String(plan.monthlyMediaMinutes) }),
  };
}

export function draftToPlanRequest(draft: ResearchPlanDraft): SaveResearchPlanLimitRequest | null {
  const monthlyDeepRuns = wholeNumberInRange(draft.deepRuns, 0, RESEARCH_DEEP_RUNS_MAX);
  const empty = draft.budget.trim().length === 0;
  const budget = empty ? null : usdTextToMicroUsd(draft.budget, RESEARCH_BUDGET_MAX_USD);
  const minutes =
    draft.mediaMinutes === undefined
      ? undefined
      : wholeNumberInRange(draft.mediaMinutes, 0, RESEARCH_MEDIA_MINUTES_MAX);
  return monthlyDeepRuns === null || minutes === null || (!empty && budget === null)
    ? null
    : {
        maxDepth: draft.maxDepth,
        monthlyDeepRuns,
        monthlyBudgetMicroUsd: budget,
        ...(minutes === undefined ? {} : { monthlyMediaMinutes: minutes }),
      };
}

export function isPlanDraftDirty(plan: ResearchPlanLimit, draft: ResearchPlanDraft): boolean {
  const stored = planToDraft(plan);
  return (
    stored.maxDepth !== draft.maxDepth ||
    stored.deepRuns !== draft.deepRuns ||
    stored.budget !== draft.budget ||
    stored.mediaMinutes !== draft.mediaMinutes
  );
}

/** A refused value and a failed request read differently; the server's text is never shown. */
export function researchGovernanceSaveErrorKey(error: unknown): string {
  return error instanceof ApiClientError && error.status === RESEARCH_GOVERNANCE_BAD_REQUEST_STATUS
    ? RESEARCH_GOVERNANCE_INVALID_KEY
    : RESEARCH_GOVERNANCE_SAVE_FAILED_KEY;
}

export function formatEstimatedUsd(microUsd: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 4,
  }).format(microUsd / MICRO_USD_PER_USD);
}

export function formatFailureRate(rate: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(rate);
}

/** The report's rows for one grouping, each with a stable key and a readable label. */
export function costTableRows(
  report: ResearchCostReport,
  groupBy: ResearchCostGroupBy,
  t: TranslateFunction,
): ResearchCostTableRow[] {
  if (groupBy === ResearchCostGroupBy.USER) {
    return report.users.map((row) => ({
      ...row,
      key: row.userId,
      label: row.userId,
      owner: null,
    }));
  }
  return report.threads.map((row) => ({
    ...row,
    key: `${row.refKind}:${row.ref}:${row.userId}`,
    label:
      row.refKind === ResearchThreadRefKind.JOB
        ? t('researchGovernance.costs.jobRef', { ref: row.ref })
        : row.ref,
    owner: row.userId,
  }));
}
