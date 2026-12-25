import type { ResearchCostGroupBy } from '../enums/research-cost-group-by.enum';
import type { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';
import type { ResearchSpendKind } from '../enums/research-spend-kind.enum';
import type { ResearchThreadRefKind } from '../enums/research-thread-ref-kind.enum';
import type { ExecuteResearchDto } from '../../research/dto/execute-research.dto';
import type { DepthBudget } from '../../research/types/research-engine.types';
import type { ProviderCounters } from '../../search/types/search-provider-health.types';

/** One stored `{queries, pages}` row of the admin's depth table. */
export type LevelBudget = {
  queries: number;
  pages: number;
};

/** Admin-set ESTIMATED price per call, micro-USD. A kind with no price counts as 0. */
export type UnitCosts = {
  /** By search provider kind (`TAVILY`, `SERPAPI`, ...). */
  search: Record<string, number>;
  platformCall: number;
  pageFetch: number;
  pageExtract: number;
};

export type GovernanceSettings = {
  level5Enabled: boolean;
  /** Speech to text for audio and video the user links (ADR-251). */
  mediaTranscriptionEnabled: boolean;
  /** Public pages of known platforms read in research and chat (platform-content module). */
  platformContentEnabled: boolean;
  fallbackMaxDepth: number;
  /** Six rows, depth 0-5. */
  levelBudgets: LevelBudget[];
  unitCosts: UnitCosts;
  /** Platform-wide daily limit of the claim comparison's model calls; 0 = off. */
  claimCheckDailyCapMicroUsd: number;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type DepthCapConfig = Pick<GovernanceSettings, 'level5Enabled' | 'fallbackMaxDepth'>;

export type PlanLimit = {
  planSlug: string;
  maxDepth: number;
  monthlyDeepRuns: number;
  monthlyBudgetMicroUsd: number | null;
  /** Minutes of linked media one user may have transcribed per UTC month. 0 = none. */
  monthlyMediaMinutes: number;
};

/** What is known about the caller's plan when a run asks for a depth. */
export type PlanDepthFacts = {
  /** False when auth-service could not say. */
  readable: boolean;
  isAdmin: boolean;
  planSlug: string | null;
  /** This plan's row; null when the plan has none. */
  limit: PlanLimit | null;
};

export type DepthDecision = {
  depth: number;
  /** Null when the asked depth was kept. */
  reason: ResearchDepthLimitReason | null;
};

/** One user's spend in the current UTC month. */
export type MonthlyUsage = {
  deepRuns: number;
  spentMicroUsd: number;
  /** Upper estimates held by deep runs still running. */
  heldMicroUsd: number;
};

export type MonthlyUsageWindow = {
  userId: string;
  monthStart: Date;
  /** Holds of runs started before this no longer count. */
  heldSince: Date;
};

/** One metered call (or several of the same kind) made by research-service. */
export type SpendUnit = {
  kind: ResearchSpendKind;
  units: number;
  /** The search provider kind of a SEARCH call. */
  providerKind: string | null;
  /** A cost already measured (speech to text), used instead of a unit price. */
  costMicroUsd?: number;
};

/** The units one research run consumed, collected while it runs. */
export type SpendScope = {
  userId: string;
  tally: SpendUnit[];
  /** Set once the run's row is totalled: a later unit goes to the user's day row instead. */
  closed: boolean;
  /** Paid from bought credit by its own hold: left out of the cost recorded toward the money limit. */
  paidMicroUsd?: number;
};

export type SpendTotals = {
  searchCalls: number;
  platformCalls: number;
  pageFetches: number;
  pageExtracts: number;
  mediaSeconds: number;
  costMicroUsd: number;
};

export type OpenRunEntry = {
  ledgerKey: string;
  userId: string;
  runId: string;
  threadId: string | null;
  jobRef: string | null;
  planSlug: string | null;
  requestedDepth: number | null;
  effectiveDepth: number | null;
  deep: boolean;
  heldMicroUsd: number;
  startedAt: Date;
};

/** What `admit` decides from the month's usage, inside the same locked transaction. */
export type OpenRunDecision<T> = {
  entry: OpenRunEntry;
  result: T;
};

export type CloseRunEntry = SpendTotals & {
  ledgerKey: string;
  failed: boolean;
  /** A failed run that consumed nothing gives its deep run back. */
  releaseDeep: boolean;
  completedAt: Date;
};

export type DirectSpendEntry = SpendTotals & {
  ledgerKey: string;
  userId: string;
  startedAt: Date;
};

export type ResearchAdmissionInput = {
  userId: string;
  runId: string;
  dto: ExecuteResearchDto;
  now: Date;
};

/** The answer of the admission step: the depth the run really uses and why. */
export type ResearchAdmission = {
  requestedDepth: number | null;
  effectiveDepth: number | null;
  reason: ResearchDepthLimitReason | null;
  planSlug: string | null;
  /** The depth table row of the effective depth; null when the run has no depth. */
  level: LevelBudget | null;
  /** The ledger row of this run; null when the ledger could not be written. */
  ledgerKey: string | null;
};

/** What the run manager is handed: the admitted request, the depth table row and notices. */
export type ResearchRunGrant = {
  dto: ExecuteResearchDto;
  budget: DepthBudget | null;
  warnings: string[];
};

export type CostReportRequest = {
  days: number;
  limit: number;
  groupBy: ResearchCostGroupBy;
};

export type CostGroupSums = {
  searchCalls: number;
  platformCalls: number;
  pageFetches: number;
  pageExtracts: number;
  costMicroUsd: number;
};

export type UserCostRow = CostGroupSums & {
  userId: string;
  runs: number;
  deepRuns: number;
  lastAt: string | null;
};

export type ThreadCostRow = CostGroupSums & {
  refKind: ResearchThreadRefKind;
  ref: string;
  userId: string;
  runs: number;
  deepRuns: number;
  lastAt: string | null;
};

export type CostReport = {
  days: number;
  since: string;
  totals: CostGroupSums & { runs: number; deepRuns: number };
  /** False when no unit price is set, so every estimate is 0. */
  pricesSet: boolean;
  users: UserCostRow[];
  threads: ThreadCostRow[];
};

export type ProviderHealthRow = ProviderCounters & {
  id: string;
  name: string;
  kind: string;
  enabled: boolean;
  status: string;
  breakerOpen: boolean;
  /** failed + timeout over every call that reached the provider; null before the first one. */
  failureRate: number | null;
};

export type ProviderHealthReport = {
  /** The counters start at zero when the process starts. */
  since: string;
  providers: ProviderHealthRow[];
};

export type GovernanceView = {
  settings: GovernanceSettings;
  plans: PlanLimit[];
  /** The built-in table, so the page can offer "reset". */
  defaultLevelBudgets: LevelBudget[];
};
