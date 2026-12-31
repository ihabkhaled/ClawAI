import type { ResearchCostGroupBy, ResearchThreadRefKind } from '@/enums/research-governance.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import type { ResearchProviderKind } from '@/types/research-provider-kind.types';

/** The wire shapes of research-service `/research/governance`. */
export type ResearchLevelBudget = {
  queries: number;
  pages: number;
};

export type ResearchUnitCosts = {
  search: Partial<Record<ResearchProviderKind, number>>;
  platformCall: number;
  pageFetch: number;
  pageExtract: number;
};

export type ResearchGovernanceSettings = {
  level5Enabled: boolean;
  /** Speech to text for linked audio and video (ADR-251); absent on an older service. */
  mediaTranscriptionEnabled?: boolean;
  /** Public pages of known platforms (platform-content); absent on an older service. */
  platformContentEnabled?: boolean;
  fallbackMaxDepth: number;
  levelBudgets: ResearchLevelBudget[];
  unitCosts: ResearchUnitCosts;
  /** Daily platform limit of the source comparison's model calls (ADR-252); absent on an older service. */
  claimCheckDailyCapMicroUsd?: number;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type ResearchPlanLimit = {
  planSlug: string;
  maxDepth: number;
  monthlyDeepRuns: number;
  monthlyBudgetMicroUsd: number | null;
  /** Minutes of linked media per user per month (ADR-251); absent on an older service. */
  monthlyMediaMinutes?: number;
};

export type ResearchGovernanceView = {
  settings: ResearchGovernanceSettings;
  plans: ResearchPlanLimit[];
  defaultLevelBudgets: ResearchLevelBudget[];
};

export type UpdateResearchGovernanceRequest = {
  level5Enabled?: boolean;
  mediaTranscriptionEnabled?: boolean;
  platformContentEnabled?: boolean;
  fallbackMaxDepth?: number;
  levelBudgets?: ResearchLevelBudget[] | null;
  unitCosts?: ResearchUnitCosts;
  claimCheckDailyCapMicroUsd?: number;
};

export type SaveResearchPlanLimitRequest = Omit<ResearchPlanLimit, 'planSlug'>;

export type ResearchCostSums = {
  searchCalls: number;
  platformCalls: number;
  pageFetches: number;
  pageExtracts: number;
  costMicroUsd: number;
};

export type ResearchUserCostRow = ResearchCostSums & {
  userId: string;
  runs: number;
  deepRuns: number;
  lastAt: string | null;
};

export type ResearchThreadCostRow = ResearchCostSums & {
  refKind: ResearchThreadRefKind;
  ref: string;
  userId: string;
  runs: number;
  deepRuns: number;
  lastAt: string | null;
};

export type ResearchCostReport = {
  days: number;
  since: string;
  totals: ResearchCostSums & { runs: number; deepRuns: number };
  pricesSet: boolean;
  users: ResearchUserCostRow[];
  threads: ResearchThreadCostRow[];
};

export type ResearchCostQuery = {
  days: number;
  groupBy: ResearchCostGroupBy;
};

export type ResearchProviderHealthRow = {
  id: string;
  name: string;
  kind: string;
  enabled: boolean;
  status: string;
  breakerOpen: boolean;
  ok: number;
  failed: number;
  timeout: number;
  skipped: number;
  failureRate: number | null;
};

export type ResearchProviderHealthReport = {
  since: string;
  providers: ResearchProviderHealthRow[];
};

/** The typed text of one depth row. */
export type ResearchLevelDraft = {
  queries: string;
  pages: string;
};

/** The settings form: every number as the text the admin is typing; prices in USD. */
export type ResearchSettingsDraft = {
  level5Enabled: boolean;
  /** Undefined = the service has no such setting: nothing is shown or sent. */
  mediaTranscriptionEnabled?: boolean;
  platformContentEnabled?: boolean;
  fallbackMaxDepth: number;
  levels: ResearchLevelDraft[];
  searchPrices: Partial<Record<ResearchProviderKind, string>>;
  platformPrice: string;
  fetchPrice: string;
  extractPrice: string;
  /** USD per day for the whole platform; empty = leave the saved limit alone. */
  claimCheckDailyCap: string;
};

export type ResearchPlanDraft = {
  maxDepth: number;
  deepRuns: string;
  /** Minutes of linked media per month; undefined = not offered by the service. */
  mediaMinutes?: string;
  /** USD per user per month; empty = no money cap. */
  budget: string;
};

export type ResearchPlanRowView = {
  planSlug: string;
  planName: string;
  draft: ResearchPlanDraft;
  isDirty: boolean;
  isSaving: boolean;
};

export type ResearchPlanOption = {
  slug: string;
  name: string;
};

export type UseResearchSettingsFormReturn = {
  draft: ResearchSettingsDraft | null;
  isSaving: boolean;
  errorKey: string | null;
  isDirty: boolean;
  change: (patch: Partial<ResearchSettingsDraft>) => void;
  changeLevel: (index: number, patch: Partial<ResearchLevelDraft>) => void;
  changeSearchPrice: (kind: ResearchProviderKind, value: string) => void;
  resetLevels: () => void;
  save: () => void;
};

export type UseResearchBillingPlansReturn = {
  plans: ResearchPlanOption[];
  /** False for an admin who may not read the billing plans. */
  canList: boolean;
};

export type UseResearchPlanMutationsReturn = {
  errorKey: string | null;
  setErrorKey: (key: string | null) => void;
  savingSlug: string | null;
  save: (input: { planSlug: string; body: SaveResearchPlanLimitRequest }) => void;
  remove: (planSlug: string) => void;
};

export type UseResearchPlanLimitsReturn = {
  rows: ResearchPlanRowView[];
  /** Plans that exist in billing and have no research row yet. */
  addable: ResearchPlanOption[];
  canListPlans: boolean;
  errorKey: string | null;
  change: (planSlug: string, patch: Partial<ResearchPlanDraft>) => void;
  save: (planSlug: string) => void;
  remove: (planSlug: string) => void;
  add: (planSlug: string) => void;
};

export type UseResearchCostReportReturn = {
  days: number;
  groupBy: ResearchCostGroupBy;
  setDays: (days: number) => void;
  setGroupBy: (groupBy: ResearchCostGroupBy) => void;
  report: ResearchCostReport | null;
  isLoading: boolean;
  isError: boolean;
};

export type UseResearchProviderHealthReturn = {
  report: ResearchProviderHealthReport | null;
  isLoading: boolean;
  isError: boolean;
  refresh: () => void;
};

export type UseResearchGovernanceReturn = {
  view: ResearchGovernanceView | null;
  isLoading: boolean;
  isError: boolean;
};

export type UseResearchGovernancePageReturn = {
  t: TranslateFunction;
  locale: string;
  isLoading: boolean;
  isError: boolean;
  settings: UseResearchSettingsFormReturn;
  plans: UseResearchPlanLimitsReturn;
  costs: UseResearchCostReportReturn;
  health: UseResearchProviderHealthReturn;
};

export type ResearchSettingsCardProps = {
  t: TranslateFunction;
  controller: UseResearchSettingsFormReturn;
};

export type ResearchPlanLimitsCardProps = {
  t: TranslateFunction;
  controller: UseResearchPlanLimitsReturn;
};

export type ResearchPlanLimitRowProps = {
  t: TranslateFunction;
  row: ResearchPlanRowView;
  onChange: (planSlug: string, patch: Partial<ResearchPlanDraft>) => void;
  onSave: (planSlug: string) => void;
  onRemove: (planSlug: string) => void;
};

export type ResearchCostCardProps = {
  t: TranslateFunction;
  locale: string;
  controller: UseResearchCostReportReturn;
};

export type ResearchCostTableProps = {
  t: TranslateFunction;
  locale: string;
  report: ResearchCostReport;
  groupBy: ResearchCostGroupBy;
};

export type ResearchCostTableRow = ResearchCostSums & {
  key: string;
  label: string;
  /** The owner of a per-Thread row; null on a per-user row. */
  owner: string | null;
  userId: string;
  runs: number;
  deepRuns: number;
};

export type ResearchProviderHealthCardProps = {
  t: TranslateFunction;
  locale: string;
  controller: UseResearchProviderHealthReturn;
};

export type ResearchNumberFieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  step?: string;
  min?: number;
  max?: number;
  /** Shown under the box, in words, when the typed text cannot be saved. */
  error?: string;
};
