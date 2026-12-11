import type { UseQueryResult } from '@tanstack/react-query';

import type {
  DeepResearchJobStatus,
  DeepResearchPlanField,
  DeepResearchRefusal,
  DeepResearchReportStatus,
  DeepResearchSettingField,
  DeepResearchStopReason,
} from '@/enums/deep-research.enum';
import type { ResearchEvidenceBundle } from '@/types';
import type { TranslateFunction } from '@/types/i18n.types';

/** The wire shapes of research-service `/research/deep` (ADR-253). */
export type DeepResearchCaps = {
  maxQueries: number;
  maxPages: number;
  maxMinutes: number;
  maxCostMicroUsd: number | null;
};

export type DeepResearchJob = {
  id: string;
  status: DeepResearchJobStatus;
  stopReason: DeepResearchStopReason | null;
  topic: string;
  questions: string[];
  threadId: string | null;
  runId: string;
  cancelRequested: boolean;
  caps: DeepResearchCaps;
  queriesUsed: number;
  pagesUsed: number;
  pagesRead: number;
  sourcesFound: number;
  failedQueries: number;
  searchCalls: number;
  pageFetches: number;
  costMicroUsd: number;
  activeSeconds: number;
  waitingUntil: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
};

export type DeepResearchReportSource = { index: number; title: string; url: string };

export type DeepResearchReportSection = {
  heading: string;
  /** `sources` are `index` values of the report's sources. */
  paragraphs: Array<{ text: string; sources: number[] }>;
};

export type DeepResearchReport =
  | { status: DeepResearchReportStatus.WRITING | DeepResearchReportStatus.UNAVAILABLE }
  | {
      status: DeepResearchReportStatus.READY;
      model: string;
      generatedAt: string;
      sections: DeepResearchReportSection[];
      sources: DeepResearchReportSource[];
    };

export type DeepResearchJobDetail = DeepResearchJob & {
  bundle: ResearchEvidenceBundle | null;
  /** Absent or null when no report was written (no model is set up for it). */
  report?: DeepResearchReport | null;
};

export type DeepResearchReportViewProps = {
  t: TranslateFunction;
  report: DeepResearchReport;
};

export type DeepResearchEligibility = {
  available: boolean;
  reason: DeepResearchRefusal | null;
  caps: DeepResearchCaps | null;
  monthlyJobs: number | null;
  jobsUsedThisMonth: number;
  estimatedMaxCostMicroUsd: number;
  pricesSet: boolean;
};

export type StartDeepResearchRequest = {
  topic: string;
  questions?: string[];
  maxQueries?: number;
  maxPages?: number;
  maxMinutes?: number;
  acknowledgeUsage: true;
};

export type DeepResearchSettings = {
  enabled: boolean;
  maxConcurrentJobs: number;
  maxQueuedJobs: number;
  maxActiveJobsPerUser: number;
  platformJobsPerDay: number;
  platformMonthlyBudgetMicroUsd: number | null;
  maxQueriesPerJob: number;
  maxPagesPerJob: number;
  maxMinutesPerJob: number;
  searchIntervalMs: number;
};

export type DeepResearchPlanLimit = DeepResearchCaps & { monthlyJobs: number };

export type DeepResearchPlan = DeepResearchPlanLimit & { planSlug: string };

export type DeepResearchAdminView = {
  settings: DeepResearchSettings;
  plans: DeepResearchPlan[];
  usage: {
    activeJobs: number;
    queuedJobs: number;
    jobsToday: number;
    monthCostMicroUsd: number;
  };
  planDefaults: DeepResearchPlanLimit;
};

/** The start form as typed. */
export type DeepResearchFormDraft = {
  topic: string;
  questions: string;
  maxQueries: string;
  consent: boolean;
};

export type DeepResearchSettingsDraft = Record<DeepResearchSettingField, string> & {
  enabled: boolean;
  budgetUsd: string;
};

export type DeepResearchPlanDraft = Record<DeepResearchPlanField, string> & {
  maxCostUsd: string;
};

export type UseDeepResearchFormReturn = {
  draft: DeepResearchFormDraft;
  canSubmit: boolean;
  isStarting: boolean;
  errorKey: string | null;
  change: (patch: Partial<DeepResearchFormDraft>) => void;
  submit: () => void;
};

export type UseDeepResearchActionsReturn = {
  errorKey: string | null;
  cancellingId: string | null;
  isAttaching: boolean;
  cancel: (jobId: string) => void;
  useInChat: (job: DeepResearchJob) => void;
};

export type UseDeepResearchPageReturn = {
  t: TranslateFunction;
  locale: string;
  eligibility: DeepResearchEligibility | null;
  isLoading: boolean;
  isError: boolean;
  jobs: DeepResearchJob[];
  selected: DeepResearchJobDetail | null;
  select: (jobId: string) => void;
  form: UseDeepResearchFormReturn;
  actions: UseDeepResearchActionsReturn;
};

export type DeepResearchStartCardProps = {
  t: TranslateFunction;
  locale: string;
  eligibility: DeepResearchEligibility;
  form: UseDeepResearchFormReturn;
};

export type DeepResearchJobRowProps = {
  t: TranslateFunction;
  locale: string;
  job: DeepResearchJob;
  isSelected: boolean;
  isCancelling: boolean;
  onSelect: (jobId: string) => void;
  onCancel: (jobId: string) => void;
};

export type DeepResearchResultCardProps = {
  t: TranslateFunction;
  locale: string;
  job: DeepResearchJobDetail;
  isAttaching: boolean;
  onUseInChat: (job: DeepResearchJob) => void;
};

export type DeepResearchPlanRow = {
  planSlug: string;
  planName: string;
  draft: DeepResearchPlanDraft;
  isDirty: boolean;
};

export type NamedBillingPlan = { slug: string; name: string };

/** One admin write and what to reset when it succeeded. */
export type DeepResearchWrite = {
  run: () => Promise<unknown>;
  done: () => void;
};

export type UseDeepResearchAdminDataReturn = {
  view: DeepResearchAdminView | null;
  isError: boolean;
  isSaving: boolean;
  errorKey: string | null;
  save: (body: DeepResearchSettings | null, done: () => void) => void;
  savePlan: (planSlug: string, body: DeepResearchPlanLimit | null, done: () => void) => void;
  removePlan: (planSlug: string) => void;
};

export type UseDeepResearchSettingsDraftReturn = {
  draft: DeepResearchSettingsDraft | null;
  changeSettings: (patch: Partial<DeepResearchSettingsDraft>) => void;
  saveSettings: () => void;
};

export type UseDeepResearchPlanRowsReturn = {
  rows: DeepResearchPlanRow[];
  addable: NamedBillingPlan[];
  changePlan: (planSlug: string, patch: Partial<DeepResearchPlanDraft>) => void;
  savePlan: (planSlug: string) => void;
  addPlan: (planSlug: string) => void;
};

export type UseDeepResearchAdminReturn = {
  t: TranslateFunction;
  locale: string;
  view: DeepResearchAdminView | null;
  isError: boolean;
  draft: DeepResearchSettingsDraft | null;
  changeSettings: (patch: Partial<DeepResearchSettingsDraft>) => void;
  saveSettings: () => void;
  isSaving: boolean;
  rows: DeepResearchPlanRow[];
  addable: NamedBillingPlan[];
  changePlan: (planSlug: string, patch: Partial<DeepResearchPlanDraft>) => void;
  savePlan: (planSlug: string) => void;
  removePlan: (planSlug: string) => void;
  addPlan: (planSlug: string) => void;
  errorKey: string | null;
};

export type DeepResearchAdminSettingsProps = {
  controller: UseDeepResearchAdminReturn;
  draft: DeepResearchSettingsDraft;
};

export type DeepResearchAdminPlanRowProps = {
  controller: UseDeepResearchAdminReturn;
  row: DeepResearchPlanRow;
};

export type DeepResearchQueriesReturn = {
  eligibility: UseQueryResult<DeepResearchEligibility>;
  jobs: UseQueryResult<DeepResearchJob[]>;
  detail: UseQueryResult<DeepResearchJobDetail>;
  select: (jobId: string) => void;
};

export type UseDeepResearchComposerLinkReturn = {
  visible: boolean;
  label: string;
};
